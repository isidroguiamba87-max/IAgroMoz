// Serviço de API para React — IAgroMOZ
// ⚠️  Para mudar o servidor, edite APENAS: react-app/src/config/api.js
import { API_BASE as API_BASE_URL } from '../config/api';
import { FEATURE_PLANOS } from '../config/features';
import { parsePlanLimit } from '../utils/planLimit';

// Decodifica payload JWT sem verificar assinatura (só para ler exp)
function _jwtExp(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.exp ? payload.exp * 1000 : null; // ms
  } catch (e) { return null; }
}

const REQUEST_TIMEOUT_MS = 30_000

class APIService {
  constructor() {
    this.baseURL = API_BASE_URL;
    this._refreshing = null; // lock: Promise em curso ou null
    this._firstRequest = true; // flag para mostrar loading no primeiro request
  }

  // ─── Auth headers ────────────────────────────────────────────────────────────

  getAuthHeaders() {
    const token = localStorage.getItem('access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  // Authorization é sempre lido do localStorage no momento da chamada,
  // garantindo que o retry usa o token novo e não o antigo.
  _buildConfig(options) {
    const isFormData = options.body instanceof FormData;
    const { headers: optHeaders = {}, quiet: _quiet, ...rest } = options;
    const { Authorization: _drop, ...safeHeaders } = optHeaders;
    return {
      ...rest,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...safeHeaders,
        ...this.getAuthHeaders(),
      },
    };
  }

  // ─── Refresh preventivo ──────────────────────────────────────────────────────

  // Antes de mutações (POST/PUT/PATCH/DELETE), verifica se o token expira
  // nos próximos 30s e faz refresh antecipado para evitar 401 desnecessário.
  async _ensureFreshToken() {
    const token = localStorage.getItem('access_token');
    if (!token) return;
    const exp = _jwtExp(token);
    if (!exp) return;
    const msLeft = exp - Date.now();
    if (msLeft < 30_000) {
      // Token expira em menos de 30s — refresh preventivo
      await this._refreshOnce();
    }
  }

  // ─── Core request ────────────────────────────────────────────────────────────

  async request(endpoint, options = {}) {
    const url = `${this.baseURL}${endpoint}`;
    const isTokenEndpoint = endpoint.includes('/token/');
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes((options.method || 'GET').toUpperCase());

    // Refresh preventivo antes de mutações autenticadas
    if (isMutation && !isTokenEndpoint && localStorage.getItem('access_token')) {
      await this._ensureFreshToken();
    }

    // Mostrar loading overlay no primeiro request da sessão
    const isFirst = this._firstRequest
    if (isFirst) {
      this._firstRequest = false
      window.dispatchEvent(new CustomEvent('server-loading-start'))
    }

    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

      let response
      try {
        response = await fetch(url, { ...this._buildConfig(options), signal: controller.signal })
      } finally {
        clearTimeout(timeoutId)
      }

      if (isFirst) window.dispatchEvent(new CustomEvent('server-loading-end'))

      // 401 → access token expirou → tentar refresh e repetir
      if (response.status === 401 && !isTokenEndpoint) {
        const renewed = await this._refreshOnce();

        if (!renewed) {
          // Aguarda 1s antes de mostrar erro — dá tempo ao Render de processar
          await new Promise(r => setTimeout(r, 1000));
          // Só avisa em ações reais (POST/PUT/PATCH/DELETE) — um 401 num GET
          // de visualização (ex: visitante a ver Técnicas) já é tratado em
          // silêncio por cada página, não deve acender o popup sozinho.
          if (isMutation) window.dispatchEvent(new CustomEvent('auth-required', { detail: { message: 'A tua sessão expirou. Entra novamente para continuar.' } }));
          throw { status: 401, message: 'Sessão expirada. Faça login novamente.', data: null };
        }

        // Retry com novo access token (sem timeout extra — o original já passou)
        const retry = await fetch(url, this._buildConfig(options));
        if (retry.status === 401) {
          this._clearAuth();
          await new Promise(r => setTimeout(r, 1000));
          if (isMutation) window.dispatchEvent(new CustomEvent('auth-required', { detail: { message: 'A tua sessão expirou. Entra novamente para continuar.' } }));
          throw { status: 401, message: 'Sessão expirada. Faça login novamente.', data: null };
        }
        return this._handleResponse(retry);
      }

      return this._handleResponse(response);
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw { status: 408, message: 'O servidor demorou demasiado a responder. Tente novamente.', data: null }
      }
      if (isFirst) window.dispatchEvent(new CustomEvent('server-loading-end'))
      if (err && err.status) throw err;
      // Só mostrar modal se for mesmo falha de rede (servidor inacessível)
      // TypeError: Failed to fetch = sem ligação ao servidor
      const isNetworkFailure = err instanceof TypeError && (
        err.message === 'Failed to fetch' ||
        err.message === 'NetworkError when attempting to fetch resource.' ||
        err.message.includes('net::ERR_') ||
        err.message.includes('Network request failed')
      )
      // quiet: pedidos de fundo (estado do plano, polling de pagamento) não abrem o popup
      if (isNetworkFailure && !options.quiet) {
        window.dispatchEvent(new CustomEvent('network-error', {
          detail: 'Não foi possível contactar o servidor. O servidor pode estar a iniciar após inatividade — aguarda 30 segundos e tenta novamente.'
        }))
      }
      throw new Error(`Erro de rede: ${err.message}`);
    }
  }

  // ─── Refresh lock ────────────────────────────────────────────────────────────

  // Garante que apenas 1 refresh corre de cada vez.
  // Chamadas simultâneas aguardam o mesmo Promise.
  _refreshOnce() {
    if (this._refreshing) return this._refreshing;
    this._refreshing = this._doRefresh().finally(() => {
      this._refreshing = null;
    });
    return this._refreshing;
  }

  async _doRefresh() {
    const refresh = localStorage.getItem('refresh_token');
    if (!refresh) {
      this._clearAuth();
      return false;
    }

    try {
      const res = await fetch(`${this.baseURL}/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });

      if (!res.ok) {
        // Refresh token inválido/expirado/blacklisted
        this._clearAuth();
        return false;
      }

      const data = await res.json();
      localStorage.setItem('access_token', data.access);
      // Guardar novo refresh token se vier (ROTATE_REFRESH_TOKENS=True)
      if (data.refresh) {
        localStorage.setItem('refresh_token', data.refresh);
      }
      return true;
    } catch (e) {
      // Erro de rede — não limpar sessão, pode ser temporário
      return false;
    }
  }

  // ─── Response handler ────────────────────────────────────────────────────────

  async _handleResponse(response) {
    const text = await response.text().catch(() => '');
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!response.ok) {
      // Erros de negócio do billing vêm como { error: { code, message, fields } }
      const apiError = data?.error && typeof data.error === 'object' ? data.error : null
      const isBilling = (response.url || '').includes('/api/billing/')
      const planLimit = FEATURE_PLANOS && response.status === 403 ? parsePlanLimit(data) : null
      if (planLimit) {
        // Limite do plano: janela própria (PlanLimitModal), nunca o toast genérico
        window.dispatchEvent(new CustomEvent('plan-limit', { detail: planLimit }))
      } else if (response.status === 403 && !isBilling) {
        const message = apiError?.message || data?.detail || data?.message || 'Acesso negado. Você não tem permissão para esta ação.'
        window.dispatchEvent(new CustomEvent('api-forbidden', { detail: { status: 403, message } }))
      }
      throw {
        status: response.status,
        message: apiError?.message || data?.detail || data?.message || `Erro ${response.status}`,
        code: planLimit?.code || apiError?.code || null,
        fields: apiError?.fields || null,
        planLimit,
        data,
      };
    }
    return data;
  }

  handleResponse(response) {
    return this._handleResponse(response);
  }

  // ─── Clear auth ──────────────────────────────────────────────────────────────

  // Apaga os tokens e todos os dados do utilizador guardados no aparelho
  // (userEmail, userContact, userNuit, userStoreAddress…). Antes, a sessão
  // expirada deixava o NUIT, o contacto e as moradas no localStorage.
  _removeUserData() {
    try {
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && /^user[A-Z]/.test(k)) keys.push(k);
      }
      keys.forEach(k => localStorage.removeItem(k));
    } catch { /* localStorage indisponível */ }
  }

  _clearAuth() {
    this._removeUserData();
    window.dispatchEvent(new CustomEvent('auth-changed'));
  }

  // ─── HTTP helpers ────────────────────────────────────────────────────────────

  get(endpoint, params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(qs ? `${endpoint}?${qs}` : endpoint, { method: 'GET' });
  }

  post(endpoint, data = {}) {
    return this.request(endpoint, { method: 'POST', body: JSON.stringify(data) });
  }

  put(endpoint, data = {}) {
    return this.request(endpoint, { method: 'PUT', body: JSON.stringify(data) });
  }

  delete(endpoint) {
    return this.request(endpoint, { method: 'DELETE' });
  }

  // ─── Auth methods ────────────────────────────────────────────────────────────

  async login(email, password) {
    const data = await this.post('/token/', { email, password });
    localStorage.setItem('access_token', data.access);
    localStorage.setItem('refresh_token', data.refresh);
    if (data.user?.id) localStorage.setItem('userId', data.user.id);
    // Após login, buscar perfil completo para guardar nome, role e dados de registo
    try {
      await this.getUserProfile();
      await this._cacheRoleProfile();
    } catch (e) { console.warn('Profile cache após login falhou:', e) }
    window.dispatchEvent(new CustomEvent('auth-changed'));
    return data;
  }

  // POST /auth/google/  { id_token }
  async loginWithGoogle(idToken) {
    const data = await this.post('/auth/google/', { id_token: idToken });
    localStorage.setItem('access_token', data.access);
    localStorage.setItem('refresh_token', data.refresh);
    if (data.user?.id) localStorage.setItem('userId', String(data.user.id));
    try {
      await this.getUserProfile();
      await this._cacheRoleProfile();
    } catch (e) { console.warn('Profile cache após login Google falhou:', e) }
    window.dispatchEvent(new CustomEvent('auth-changed'));
    return data;
  }

  // PATCH /users/me/complete-profile/  { first_name, last_name, district_id, phone, ... }
  async completeProfile(data) {
    const result = await this.request('/users/me/complete-profile/', {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    });
    try { await this.getUserProfile() } catch (e) {}
    return result;
  }

  // Carrega e guarda dados específicos do role (produtor/vendedor) no localStorage
  async _cacheRoleProfile() {
    const role = (localStorage.getItem('userRole') || '').toLowerCase()
    try {
      if (role === 'producer') {
        const p = await this.getProducerProfile().catch(() => null)
        if (p) {
          if (p.contact)      localStorage.setItem('userContact',     p.contact)
          if (p.farm_address) localStorage.setItem('userFarmAddress', p.farm_address)
        }
      } else if (role === 'seller') {
        const s = await this.getSellerProfile().catch(() => null)
        if (s) {
          if (s.contact)       localStorage.setItem('userContact',      s.contact)
          if (s.store_name)    localStorage.setItem('userStoreName',    s.store_name)
          if (s.store_address) localStorage.setItem('userStoreAddress', s.store_address)
          if (s.nuit)          localStorage.setItem('userNuit',         s.nuit)
          if (s.seller_type)   localStorage.setItem('userSellerType',   s.seller_type)
        }
      }
    } catch (_) {}
  }

  refreshToken() {
    return this._refreshOnce();
  }

  async logout() {
    try {
      const refresh = localStorage.getItem('refresh_token');
      await this.post('/users/logout/', { refresh });
    } catch (error) {
      console.error('Erro ao fazer logout:', error);
    } finally {
      this._clearAuth();
    }
  }

  // ─── Registo (3 endpoints separados) ────────────────────────────────────────

  registerNormal(data) {
    // { email, password, first_name, last_name, district_id, gender }
    return this.post('/users/register/normal/', data);
  }

  registerProducer(data) {
    // { email, password, first_name, last_name, district_id, gender, contact, farm_address }
    return this.post('/users/register/producer/', data);
  }

  registerSeller(data) {
    // { email, password, first_name, last_name, district_id, gender, seller_type, store_name, nuit, contact, store_address }
    return this.post('/users/register/seller/', data);
  }

  // Alias de compatibilidade
  async register(userData) {
    return this.registerNormal(userData);
  }

  // ─── Perfil do Utilizador ────────────────────────────────────────────────────

  async getUserProfile() {
    // GET /users/me/
    const profile = await this.get('/users/me/')
    if (profile) {
      // Guardar ID
      if (profile.id) localStorage.setItem('userId', String(profile.id))

      // Nome: API retorna first_name + last_name
      const fullName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
        || profile.username || ''
      if (fullName) localStorage.setItem('userName', fullName)

      // Foto de perfil — campo é profile_photo
      const foto = profile.profile_photo || profile.foto_perfil
      if (foto) localStorage.setItem('userFoto', foto)
      else localStorage.removeItem('userFoto')

      // Role: API retorna role = NORMAL/PRODUCER/SELLER/ADMIN
      const prevRole = localStorage.getItem('userRole')
      const role = (profile.role || '').toUpperCase()
      if (role === 'ADMIN') {
        localStorage.setItem('userRole', 'admin')
      } else if (role === 'PRODUCER') {
        localStorage.setItem('userRole', 'producer')
      } else if (role === 'SELLER') {
        localStorage.setItem('userRole', 'seller')
      } else {
        localStorage.setItem('userRole', 'user')
      }

      // Guardar can_sell (permissão de venda)
      const canSell = profile.can_sell === true || profile.can_sell === 'true'
      localStorage.setItem('userCanSell', canSell ? 'true' : 'false')

      // Guardar contacto (usado na partilha automática de WhatsApp)
      const contact = profile.contact || profile.phone || profile.whatsapp || ''
      if (contact) localStorage.setItem('userContact', contact)
      else localStorage.removeItem('userContact')

      // Cache alargado — dados do registo para auto-preenchimento em toda a plataforma
      if (profile.email)    localStorage.setItem('userEmail',    profile.email)
      if (profile.username) localStorage.setItem('userUsername', profile.username)
      if (profile.gender)   localStorage.setItem('userGender',   profile.gender)
      const dist = profile.district || profile.distrito
      if (dist?.id)   localStorage.setItem('userDistrictId',   String(dist.id))
      if (dist?.name || dist?.nome) localStorage.setItem('userDistrictName', dist.name || dist.nome)
      const prov = dist?.province || dist?.provincia
      if (prov?.id)   localStorage.setItem('userProvinceId',   String(prov.id))
      if (prov?.name || prov?.nome) localStorage.setItem('userProvinceName', prov.name || prov.nome)

      // Notificação de aprovação — se passou de 'user' para 'seller'/'producer'/'admin'
      const newRole = localStorage.getItem('userRole')
      if (prevRole === 'user' && (newRole === 'seller' || newRole === 'producer' || newRole === 'admin')) {
        try {
          const myId = String(profile.id)
          const key = `app_notifications_${myId}`
          const notifs = JSON.parse(localStorage.getItem(key) || '[]')
          const alreadyNotified = notifs.some(n => n.type === 'role_approved')
          if (!alreadyNotified) {
            notifs.unshift({
              id: Date.now(),
              type: 'role_approved',
              icon: 'bi-patch-check-fill',
              message: newRole === 'admin'
                ? 'Foste aprovado como Administrador! Tens acesso total à plataforma. 🎉'
                : 'Foste aprovado como Produtor/Vendedor certificado! Já podes publicar produtos e técnicas. 🌱',
              read: false,
              time: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
              date: new Date().toLocaleDateString('pt-PT')
            })
            localStorage.setItem(key, JSON.stringify(notifs.slice(0, 50)))
          }
        } catch (_) {}
      }
    }
    return profile
  }

  // Verifica se o utilizador logado tem permissão para publicar (produto/técnica)
  async checkPublishPermission() {
    const token = localStorage.getItem('access_token')
    if (!token) return { allowed: false, reason: 'not_logged_in' }
    try {
      const profile = await this.get('/users/me/')
      if (!profile) return { allowed: false, reason: 'no_profile' }
      const role = (profile.role || '').toUpperCase()
      const allowed = ['PRODUCER', 'SELLER', 'ADMIN'].includes(role)
      // Atualizar localStorage com dados frescos
      if (role === 'ADMIN') localStorage.setItem('userRole', 'admin')
      else if (role === 'PRODUCER') localStorage.setItem('userRole', 'producer')
      else if (role === 'SELLER') localStorage.setItem('userRole', 'seller')
      return { allowed, profile }
    } catch (_) {
      // Fallback para localStorage se API falhar
      const r = localStorage.getItem('userRole') || ''
      const allowed = ['admin', 'seller', 'producer'].includes(r)
      return { allowed, reason: 'offline_check' }
    }
  }

  // PATCH /users/me/update/  — não precisa de ID
  updateUserProfile(idOrData, userData) {
    // Suporta chamada antiga updateUserProfile(id, data) e nova updateUserProfile(data)
    const data = userData !== undefined ? userData : idOrData
    const isFormData = data instanceof FormData
    if (isFormData) {
      return this.request('/users/me/update/', {
        method: 'PATCH',
        body: data,
        headers: { ...this.getAuthHeaders() }
      })
    }
    return this.request('/users/me/update/', {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    })
  }

  // GET /users/{id}/public-profile/
  getUserPublicProfile(id) {
    return this.get(`/users/${id}/public-profile/`)
  }

  async changePassword(oldPassword, newPassword) {
    const res = await this.post('/users/change-password/', {
      old_password: oldPassword,
      new_password: newPassword
    })
    // O backend anula as sessões antigas e devolve tokens novos para este aparelho.
    if (res?.access) localStorage.setItem('access_token', res.access)
    if (res?.refresh) localStorage.setItem('refresh_token', res.refresh)
    return res
  }

  // ─── Users CRUD (generic) ───────────────────────────────────────────────────

  // GET /users/  (requires auth)
  getUsers(params = {}) {
    return this.get('/users/', params)
  }

  // GET /users/{id}/
  getUser(id) {
    return this.get(`/users/${id}/`)
  }

  // PATCH /users/{id}/
  updateUserById(id, data) {
    return this.request(`/users/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    })
  }

  // DELETE /users/{id}/
  deleteUserById(id) {
    return this.delete(`/users/${id}/`)
  }

  // ─── Perfil completo / produtor / vendedor ───────────────────────────────────

  getFullProfile() {
    return this.get('/users/me/full-profile/')
  }

  getProducerProfile() {
    return this.get('/users/me/producer-profile/')
  }

  updateProducerProfile(data) {
    return this.request('/users/me/producer-profile/update/', {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    })
  }

  getSellerProfile() {
    return this.get('/users/me/seller-profile/')
  }

  updateSellerProfile(data) {
    return this.request('/users/me/seller-profile/update/', {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    })
  }

  // ─── Localização — endpoints públicos (sem autenticação) ────────────────────

  async getProvinces() {
    const res = await fetch(`${this.baseURL}/provinces/`)
    const data = await res.json()
    return Array.isArray(data) ? data : (data.results || [])
  }

  getProvince(id) {
    return this.get(`/provinces/${id}/`);
  }

  createProvince(name) {
    return this.post('/provinces/', { name });
  }

  updateProvince(id, data) {
    return this.put(`/provinces/${id}/`, data);
  }

  deleteProvince(id) {
    return this.delete(`/provinces/${id}/`);
  }

  async getDistricts(provinceId) {
    const url = provinceId
      ? `${this.baseURL}/districts/?id=${provinceId}`
      : `${this.baseURL}/districts/`
    const res = await fetch(url)
    const data = await res.json()
    return Array.isArray(data) ? data : (data.results || [])
  }

  getDistrict(id) {
    return this.get(`/districts/${id}/`);
  }

  createDistrict(name, provinceId) {
    return this.post('/districts/', { name, province_id: provinceId });
  }

  updateDistrict(id, data) {
    return this.put(`/districts/${id}/`, data);
  }

  deleteDistrict(id) {
    return this.delete(`/districts/${id}/`);
  }

  // ─── Técnicas ────────────────────────────────────────────────────────────────

  getTechniques() {
    return this.get('/techniques/');
  }

  getTechnique(id) {
    return this.get(`/techniques/${id}/`);
  }

  createTechnique(techniqueData) {
    if (techniqueData instanceof FormData) {
      return this.request('/techniques/', {
        method: 'POST',
        body: techniqueData,
        headers: { ...this.getAuthHeaders() }
      });
    }
    return this.post('/techniques/', techniqueData);
  }

  updateTechnique(id, techniqueData) {
    if (techniqueData instanceof FormData) {
      return this.request(`/techniques/${id}/`, {
        method: 'PATCH',
        body: techniqueData,
        headers: { ...this.getAuthHeaders() }
      });
    }
    return this.request(`/techniques/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(techniqueData),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    });
  }

  deleteTechnique(id) {
    return this.delete(`/techniques/${id}/`);
  }

  // vote: "APPROVE" | "REJECT"
  voteTechnique(techniqueId, vote) {
    return this.post(`/techniques/${techniqueId}/vote/`, { vote });
  }

  // ─── Techniques — Comentários ─────────────────────────────────────────────────

  getTechniqueComments(techniqueId) {
    return this.get(`/techniques/${techniqueId}/comments/`);
  }

  createTechniqueComment(techniqueId, message, parentId = null) {
    const data = { message };
    if (parentId !== null && parentId !== undefined) data.parent = parentId;
    return this.post(`/techniques/${techniqueId}/comments/`, data);
  }

  deleteTechniqueComment(id) {
    return this.delete(`/techniques/comments/${id}/`);
  }

  // ─── Marketplace — Produtos ──────────────────────────────────────────────────

  getMyProducts() {
    return this.get('/marketplace/products/');
  }

  getProducts(params = {}) {
    return this.get('/marketplace/products/', params);
  }

  getProduct(id) {
    return this.get(`/marketplace/products/${id}/`);
  }

  createProduct(productData) {
    return this.request('/marketplace/products/', {
      method: 'POST',
      body: productData,
      headers: { ...this.getAuthHeaders() }
    });
  }

  updateProduct(id, productData) {
    if (productData instanceof FormData) {
      return this.request(`/marketplace/products/${id}/`, {
        method: 'PATCH',
        body: productData,
        headers: { ...this.getAuthHeaders() }
      });
    }
    return this.request(`/marketplace/products/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(productData),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    });
  }

  deleteProduct(id) {
    return this.delete(`/marketplace/products/${id}/`);
  }

  // POST /marketplace/products/{id}/add_photo/ — multipart, campo "image". Máx. 5 fotos, 5MB, jpeg/png/webp.
  addProductPhoto(productId, file) {
    const data = new FormData()
    data.append('image', file)
    return this.request(`/marketplace/products/${productId}/add_photo/`, {
      method: 'POST',
      body: data,
      headers: { ...this.getAuthHeaders() }
    });
  }

  // DELETE /marketplace/products/{id}/remove_photo/{photoId}/
  removeProductPhoto(productId, photoId) {
    return this.delete(`/marketplace/products/${productId}/remove_photo/${photoId}/`);
  }

  getProductCategories() {
    return this.get('/marketplace/products/categories/');
  }

  // GET /marketplace/products/base_units/
  // Lista as unidades base disponíveis (KG, TON, LITER, UNIT, etc.)
  getBaseUnits() {
    return this.get('/marketplace/products/base_units/');
  }

  // POST /marketplace/products/{id}/buy/
  // Aceita unit_id e quantity no body
  buyProduct(id, unitId = null, quantity = 1) {
    const data = { quantity }
    if (unitId) data.unit_id = unitId
    return this.post(`/marketplace/products/${id}/buy/`, data)
  }

  // GET /marketplace/products/{id}/transactions/
  getProductTransactions(id) {
    return this.get(`/marketplace/products/${id}/transactions/`);
  }

  // ─── Marketplace — Unidades de venda (ProductUnit) ───────────────────────────

  // GET /marketplace/product-units/sale_unit_choices/
  getSaleUnitChoices() {
    return this.get('/marketplace/product-units/sale_unit_choices/')
  }

  // GET /marketplace/product-units/  (lista as unidades do vendedor autenticado)
  getMyProductUnits() {
    return this.get('/marketplace/product-units/')
  }

  // GET /marketplace/product-units/{id}/
  getProductUnit(id) {
    return this.get(`/marketplace/product-units/${id}/`)
  }

  // POST /marketplace/product-units/
  // Body: { product_id, unit_type, custom_unit_name, multiplier, price, is_active }
  createProductUnit(data) {
    return this.post('/marketplace/product-units/', data)
  }

  // PATCH /marketplace/product-units/{id}/
  updateProductUnit(id, data) {
    return this.request(`/marketplace/product-units/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    })
  }

  // DELETE /marketplace/product-units/{id}/
  deleteProductUnit(id) {
    return this.delete(`/marketplace/product-units/${id}/`)
  }

  // ─── Marketplace — Avaliações ────────────────────────────────────────────────

  // POST /api/marketplace/ratings/{product_id}/rate_product/
  // Body: { score: 4.5, comment: "Muito bom!" }
  // Erros: 400 se auto-avaliação, duplicado, ou score fora de [1.0, 5.0]
  rateProduct(productId, score, comment = '') {
    return this.post(`/marketplace/ratings/${productId}/rate_product/`, { score, comment });
  }

  // POST /api/marketplace/ratings/{seller_id}/rate_seller/
  // Body: { score: 3.0, comment: "Entrega rápida" }
  rateVendedor(sellerId, score, comment = '') {
    return this.post(`/marketplace/ratings/${sellerId}/rate_seller/`, { score, comment });
  }

  // Compatibilidade — getProductRatings
  getProductRatings(productId) {
    return this.get(`/marketplace/products/${productId}/`).then(p => ({
      average_rating: p.average_rating,
      total_ratings: p.total_ratings,
      media_avaliacao: p.average_rating,
      total_avaliacoes: p.total_ratings,
    })).catch(() => ({}))
  }

  // Compatibilidade — getProductAvaliacoes
  getProductAvaliacoes(productId) {
    return this.get(`/marketplace/products/${productId}/`).then(p => {
      const candidates = p?.ratings || p?.avaliacoes || p?.product_ratings || p?.reviews || p?.ratings_list
      if (Array.isArray(candidates)) return candidates
      return []
    }).catch(() => [])
  }

  // Compatibilidade — getSellerAvaliacoes (endpoint não existe na API, retorna vazio)
  getSellerAvaliacoes(_sellerId) {
    return Promise.resolve([])
  }

  // ─── Marketplace — Transações ────────────────────────────────────────────────

  // params: { role: 'seller' | 'buyer' } — 'seller' = pedidos recebidos (produtos
  // dele), 'buyer' = compras que ele fez a outros. Sem role, devolve ambos
  // misturados (comportamento antigo, usado só onde isso já é o desejado).
  getTransactions(params = {}) {
    return this.get('/marketplace/transactions/', params);
  }

  getTransaction(id) {
    return this.get(`/marketplace/transactions/${id}/`);
  }

  confirmTransaction(id) {
    return this.post(`/marketplace/transactions/${id}/confirm/`);
  }

  cancelTransaction(id, reason = '') {
    return this.post(`/marketplace/transactions/${id}/cancel/`, reason ? { reason } : {});
  }

  concludeTransaction(id) {
    return this.post(`/marketplace/transactions/${id}/conclude/`);
  }

  // ─── Marketplace — Chat de Negociação ────────────────────────────────────────
  // O chat só existe depois do vendedor confirmar a reserva (RESERVED →
  // AWAITING_PAYMENT via confirmTransaction) — é o backend quem o cria nesse
  // momento; o frontend nunca cria chats, só os consulta. Independente do
  // Chat IA (getChatSessions/sendChatMessage abaixo, que são para /chat/... da IA).

  // GET /marketplace/chats/ — chats ACTIVE do utilizador
  getNegotiationChats() {
    return this.get('/marketplace/chats/')
  }

  // GET /marketplace/chats/{id}/ — inclui last_message e unread_count
  getNegotiationChat(id) {
    return this.get(`/marketplace/chats/${id}/`)
  }

  // GET /marketplace/chats/{id}/messages/ — marca mensagens como lidas
  getNegotiationMessages(chatId) {
    return this.get(`/marketplace/chats/${chatId}/messages/`)
  }

  // POST /marketplace/chats/{id}/messages/ — apenas em chats ACTIVE
  sendNegotiationMessage(chatId, content) {
    return this.post(`/marketplace/chats/${chatId}/messages/`, { content })
  }

  getChatReservations(chatId) {
    return this.get(`/marketplace/chats/${chatId}/reservations/`)
  }

  // GET /marketplace/reservations/{transaction_id}/chat/ — obtém o chat da reserva
  getReservationChat(transactionId) {
    return this.get(`/marketplace/reservations/${transactionId}/chat/`)
  }

  // ─── Planos e pagamentos (/api/billing) ────────────────────────────────────
  // Tudo devolve 404 enquanto NIVEIS_ATIVOS=off no servidor.

  _clean(params = {}) {
    return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''))
  }

  getBillingSubscription() {
    return this.request('/billing/me/subscription/', { method: 'GET', quiet: true })
  }

  getPlans(params = {}) {
    return this.get('/billing/plans/', this._clean(params))
  }

  getQuote(params) {
    return this.get('/billing/quote/', this._clean(params))
  }

  getUserTypes(profile) {
    return this.get('/billing/user-types/', this._clean({ profile }))
  }

  startTrial(organization = null) {
    return this.post('/billing/trials/', organization ? { organization } : {})
  }

  getOrders(page = 1) {
    return this.get('/billing/orders/', { page })
  }

  getOrder(reference, { quiet = false } = {}) {
    return this.request(`/billing/orders/${encodeURIComponent(reference)}/`, { method: 'GET', quiet })
  }

  // idempotencyKey: gerada uma vez por clique e reutilizada nas repetições
  createOrder(data, idempotencyKey) {
    return this.request('/billing/orders/', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  }

  cancelOrder(reference) {
    return this.post(`/billing/orders/${encodeURIComponent(reference)}/cancel/`)
  }

  getManualInstructions(reference) {
    return this.get(`/billing/orders/${encodeURIComponent(reference)}/manual-instructions/`)
  }

  uploadProof(reference, { file, transactionId, declaredAmount, payerPhone }) {
    const form = new FormData()
    form.append('file', file)
    form.append('transaction_id', transactionId)
    if (declaredAmount) form.append('declared_amount', declaredAmount)
    if (payerPhone) form.append('payer_phone', payerPhone)
    return this.request(`/billing/orders/${encodeURIComponent(reference)}/proof/`, { method: 'POST', body: form })
  }

  payOrderMpesa(reference, msisdn, idempotencyKey) {
    return this.request(`/billing/orders/${encodeURIComponent(reference)}/pay/`, {
      method: 'POST',
      body: JSON.stringify({ method: 'MPESA', msisdn }),
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  }

  getPaymentStatus(paymentReference) {
    return this.request(`/billing/payments/${encodeURIComponent(paymentReference)}/`, { method: 'GET', quiet: true })
  }

  getOrganizations() {
    return this.get('/billing/organizations/')
  }

  createOrganization(data) {
    return this.post('/billing/organizations/', data)
  }

  // ─── Admin: planos e pagamentos ─────────────────────────────────────────────

  getAdminProofs(params = {}) {
    return this.get('/billing/admin/proofs/', this._clean(params))
  }

  getAdminProof(id) {
    return this.get(`/billing/admin/proofs/${id}/`)
  }

  // Ficheiro do comprovativo: sem URL público, vem com o token e devolve um Blob
  async getAdminProofFile(id) {
    const url = `${this.baseURL}/billing/admin/proofs/${id}/file/`
    let res = await fetch(url, { headers: this.getAuthHeaders(), cache: 'no-store' })
    if (res.status === 401 && await this._refreshOnce()) {
      res = await fetch(url, { headers: this.getAuthHeaders(), cache: 'no-store' })
    }
    if (!res.ok) throw { status: res.status, message: 'Não foi possível abrir o comprovativo.' }
    return res.blob()
  }

  approveProof(id, amountReceived) {
    return this.post(`/billing/admin/proofs/${id}/approve/`, { amount_received: amountReceived })
  }

  rejectProof(id, reason) {
    return this.post(`/billing/admin/proofs/${id}/reject/`, { reason })
  }

  getAdminBillingPayments(params = {}) {
    return this.get('/billing/admin/payments/', this._clean(params))
  }

  resolveAdminPayment(reference, data) {
    return this.post(`/billing/admin/payments/${encodeURIComponent(reference)}/resolve/`, data)
  }

  getAdminOrganizations(params = {}) {
    return this.get('/billing/admin/organizations/', this._clean(params))
  }

  approveOrganization(id) {
    return this.post(`/billing/admin/organizations/${id}/approve/`)
  }

  rejectOrganization(id, reason) {
    return this.post(`/billing/admin/organizations/${id}/reject/`, { reason })
  }

  getAdminBillingOrders(params = {}) {
    return this.get('/billing/admin/orders/', this._clean(params))
  }

  getReconciliation() {
    return this.get('/billing/admin/reconciliation/')
  }

  applyReconciliation() {
    return this.post('/billing/admin/reconciliation/')
  }

  // ─── Upgrade para Produtor ───────────────────────────────────────────────────

  // POST /users/upgrade-role/  — muda o papel do próprio utilizador NORMAL,
  // sem aprovação de admin. É o único caminho usado pela app (Perfil, Mercado
  // e Técnicas); o antigo pedido /users/upgrade-to-producer/ já não é usado.
  // Produtor:  { role: 'PRODUCER', contact, farm_address }
  // Vendedor:  { role: 'SELLER', seller_type, store_name, contact, store_address, nuit }
  upgradeRole(payload) {
    return this.post('/users/upgrade-role/', payload)
  }

  // ─── Admin Dashboard ─────────────────────────────────────────────────────────

  // GET /admin-dashboard/
  getAdminDashboard() {
    return this.get('/admin-dashboard/')
  }

  // GET /admin-dashboard/users/  ?role=  ?is_active=
  getAdminUsers(params = {}) {
    return this.get('/admin-dashboard/users/', params)
  }

  // POST /admin-dashboard/users/{id}/deactivate/
  deactivateUser(id) {
    return this.post(`/admin-dashboard/users/${id}/deactivate/`)
  }

  // POST /admin-dashboard/users/{id}/activate/
  activateUser(id) {
    return this.post(`/admin-dashboard/users/${id}/activate/`)
  }

  // DELETE /admin-dashboard/users/{id}/delete/
  deleteUser(id) {
    return this.delete(`/admin-dashboard/users/${id}/delete/`)
  }

  // GET /admin-dashboard/users/upgrade-requests/  ?status=PENDING|APPROVED|REJECTED
  getUpgradeRequests(params = {}) {
    return this.get('/admin-dashboard/users/upgrade-requests/', params)
  }

  // POST /users/{user_id}/approve-upgrade/  { decision: "APPROVED"|"REJECTED" }
  approveUpgrade(userId, decision) {
    return this.post(`/users/${userId}/approve-upgrade/`, { decision })
  }

  // GET /admin-dashboard/products/  ?category=  ?seller=
  getAdminProducts(params = {}) {
    return this.get('/admin-dashboard/products/', params)
  }

  // GET /admin-dashboard/posts/  ?category=
  getAdminPosts(params = {}) {
    return this.get('/admin-dashboard/posts/', params)
  }

  // GET /admin-dashboard/techniques/  ?status=
  getAdminTechniques(params = {}) {
    return this.get('/admin-dashboard/techniques/', params)
  }

  // POST /admin-dashboard/techniques/{id}/validate/
  validateTechnique(id) {
    return this.post(`/admin-dashboard/techniques/${id}/validate/`)
  }

  // POST /admin-dashboard/techniques/{id}/discard/
  discardTechnique(id) {
    return this.post(`/admin-dashboard/techniques/${id}/discard/`)
  }

  // GET /admin-dashboard/transactions/  ?status=
  getAdminTransactions(params = {}) {
    return this.get('/admin-dashboard/transactions/', params)
  }

  // GET /admin-dashboard/metrics/  ?period=daily|monthly  ?days=7|30|90
  getAdminMetrics(params = {}) {
    return this.get('/admin-dashboard/metrics/', params)
  }

  // GET /audit-logs/  ?user_email= ?action= ?resource= ?status= ?date_from= ?date_to=
  getAuditLogs(params = {}) {
    return this.get('/audit-logs/', params)
  }

  // GET /audit-logs/security/  ?event_type= ?user_email= ?ip_address= ?date_from= ?date_to=
  getAuditSecurityEvents(params = {}) {
    return this.get('/audit-logs/security/', params)
  }

  // GET /audit-logs/stats/
  getAuditStats() {
    return this.get('/audit-logs/stats/')
  }

  // ─── Seller Dashboard ────────────────────────────────────────────────────────

  // GET /seller-dashboard/  (role = SELLER ou PRODUCER, can_sell = true)
  getSellerDashboard() {
    return this.get('/seller-dashboard/')
  }

  // ─── Chat IA ─────────────────────────────────────────────────────────────────

  getChatSessions() {
    return this.get('/chat/sessions/');
  }

  createChatSession(title = 'Nova Conversa') {
    return this.post('/chat/sessions/', { title });
  }

  updateChatSessionTitle(sessionId, title) {
    return this.request(`/chat/sessions/${sessionId}/`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    });
  }

  getChatMessages(sessionId) {
    return this.get('/chat/messages/', { session_id: sessionId });
  }

  // location = { lat, lon } (já arredondados) só se a pessoa autorizou a
  // localização: serve para o tempo real dessa pergunta e não é gravada.
  sendChatMessage(message, sessionId = null, location = null) {
    const data = { message };
    if (sessionId) data.session_id = sessionId;
    if (location) { data.lat = location.lat; data.lon = location.lon; }
    return this.post('/chat/messages/', data);
  }

  // GET /chat/quota/ → { text: limites das perguntas, photo: limites das fotos }
  getChatQuota() {
    return this.get('/chat/quota/');
  }

  // ─── Diagnóstico por foto (Chat IA) ──────────────────────────────────────────
  // GET  /chat/diagnose/  → { remaining, period: {limit, used, resets_at}, day: {...},
  //                           available_at, period_hours, unlimited }
  getPhotoDiagnosisQuota() {
    return this.get('/chat/diagnose/');
  }

  // POST /chat/diagnose/  multipart { image, note?, session_id? }
  //   → { messages: [pergunta, resposta], quota, repeated? }
  //   429 quando acabou o limite do período (10 h) ou do dia
  sendPhotoDiagnosis(image, note = '', sessionId = null) {
    const formData = new FormData();
    formData.append('image', image);
    if (note) formData.append('note', note);
    if (sessionId) formData.append('session_id', sessionId);
    return this.request('/chat/diagnose/', {
      method: 'POST',
      body: formData,
      headers: { ...this.getAuthHeaders() }
    });
  }

  // ─── Notificações ────────────────────────────────────────────────────────────

  getNotifications() {
    return this.get('/notifications/');
  }

  markNotificationRead(id) {
    return this.post(`/notifications/${id}/read/`);
  }

  // ─── Enums ───────────────────────────────────────────────────────────────────

  getEnums() {
    return this.get('/enums/');
  }

  // ─── Feed — Likes ────────────────────────────────────────────────────────────

  // POST /feed/posts/{id}/like/ → retorna {status: "liked"/"unliked"}
  likeFeedPost(postId) {
    return this.post(`/feed/posts/${postId}/like/`);
  }

  // ─── Feed — Posts ─────────────────────────────────────────────────────────────

  getFeedPosts(params = {}) {
    return this.get('/feed/posts/', params);
  }

  getFeedPost(id) {
    return this.get(`/feed/posts/${id}/`);
  }

  createFeedPost(data) {
    if (data instanceof FormData) {
      return this.request('/feed/posts/', {
        method: 'POST',
        body: data,
        headers: { ...this.getAuthHeaders() }
      });
    }
    return this.post('/feed/posts/', data);
  }

  updateFeedPost(id, data) {
    if (data instanceof FormData) {
      return this.request(`/feed/posts/${id}/`, {
        method: 'PATCH',
        body: data,
        headers: { ...this.getAuthHeaders() }
      });
    }
    return this.request(`/feed/posts/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    });
  }

  deleteFeedPost(id) {
    return this.delete(`/feed/posts/${id}/`);
  }

  // POST /feed/posts/{id}/add_photo/ — multipart, campo "image". Máx. 5 fotos, 5MB, jpeg/png/webp.
  addPostPhoto(postId, file) {
    const data = new FormData()
    data.append('image', file)
    return this.request(`/feed/posts/${postId}/add_photo/`, {
      method: 'POST',
      body: data,
      headers: { ...this.getAuthHeaders() }
    });
  }

  // DELETE /feed/posts/{id}/remove_photo/{photoId}/
  removePostPhoto(postId, photoId) {
    return this.delete(`/feed/posts/${postId}/remove_photo/${photoId}/`);
  }

  // ─── Feed — Produto vinculado ao post ─────────────────────────────────────────

  // GET /feed/posts/my-products/ — produtos do utilizador com can_sell=True
  getMyLinkableProducts() {
    return this.get('/feed/posts/my-products/');
  }

  // POST /feed/posts/{id}/link-product/  { product_id, label }
  linkProductToPost(postId, productId, label) {
    return this.post(`/feed/posts/${postId}/link-product/`, { product_id: productId, label });
  }

  // DELETE /feed/posts/{id}/unlink-product/{productId}/
  unlinkProductFromPost(postId, productId) {
    return this.delete(`/feed/posts/${postId}/unlink-product/${productId}/`);
  }

  // ─── Feed — Comentários ───────────────────────────────────────────────────────

  getFeedComments(postId) {
    return this.get('/feed/comments/', { post: postId });
  }

  // { post, message, parent }
  createFeedComment(postId, message, parentId = null) {
    const data = { post: postId, message };
    if (parentId !== null && parentId !== undefined) data.parent = parentId;
    return this.post('/feed/comments/', data);
  }

  updateFeedComment(id, message) {
    return this.request(`/feed/comments/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify({ message }),
      headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() }
    });
  }

  deleteFeedComment(id) {
    return this.delete(`/feed/comments/${id}/`);
  }

  // ─── Aliases de compatibilidade ───────────────────────────────────────────────

  getCommunitySessions() {
    return this.getFeedPosts();
  }

  createCommunitySession(title, content, image = null) {
    const formData = new FormData();
    formData.append('title', title);
    formData.append('content', content);
    if (image) formData.append('image', image);
    return this.request('/feed/posts/', {
      method: 'POST',
      body: formData,
      headers: { ...this.getAuthHeaders() }
    });
  }

  deleteCommunitySession(id) {
    return this.deleteFeedPost(id);
  }

  getCommunityMessages(postId) {
    return this.getFeedComments(postId);
  }

  sendCommunityMessage(postId, message, parentId = null) {
    return this.createFeedComment(postId, message, parentId);
  }

  updateCommunityMessage(id, message) {
    return this.updateFeedComment(id, message);
  }

  deleteCommunityMessage(id) {
    return this.deleteFeedComment(id);
  }

}

export default new APIService();
