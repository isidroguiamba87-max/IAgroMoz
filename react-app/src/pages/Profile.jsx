import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import MobileNav from '../components/MobileNav'
import DesktopSidebar from '../components/DesktopSidebar'
import LoadingPlant from '../components/LoadingPlant'
import Comment from '../components/Comment'
import Avatar from '../components/Avatar'
import PhotoGrid from '../components/PhotoGrid'
import api from '../services/api'
import { addNotification } from './Notifications'
import { useTheme } from '../context/ThemeContext'
import { FieldInput, FieldSelect } from './RegisterBase'
import { getConnections, addConnection, removeConnection, isConnected } from '../components/FeedRightPanel'
import { getUserCache, genderLabel, roleLabel, setUserCache } from '../utils/userCache'
import { resolveMediaUrl, resolveProductPhoto } from '../utils/normalizers'
import { getDashboardPath } from '../utils/dashboardPaths'
import { useEntitlements } from '../context/EntitlementsContext'
import { formatDate } from '../utils/billing'

// Comprime imagem no cliente antes do upload para evitar 413
function compressImage(file, maxWidth = 1024, quality = 0.82) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const img = new Image()
      img.onload = () => {
        const ratio = Math.min(maxWidth / img.width, maxWidth / img.height, 1)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * ratio)
        canvas.height = Math.round(img.height * ratio)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(
          (blob) => resolve(blob ? new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }) : file),
          'image/jpeg', quality
        )
      }
      img.src = e.target.result
    }
    reader.readAsDataURL(file)
  })
}

function Profile() {
  const billing = useEntitlements()
  const { id } = useParams()
  const navigate = useNavigate()

  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  // Ao entrar no próprio perfil, cai primeiro em Definições — não faz sentido
  // abrir sempre no Feed/Mercado/Recomendações vazios. Ao ver o perfil de
  // outra pessoa (sem "settings" disponível), o efeito de tabs abaixo já
  // corrige automaticamente para a primeira tab válida (posts/Feed).
  const [activeTab, setActiveTab] = useState('settings') // posts | produtos | recomendacoes | settings | info
  const location = useLocation()

  // Publicações do feed
  const [posts, setPosts] = useState([])
  const [loadingPosts, setLoadingPosts] = useState(false)
  const [postsError, setPostsError] = useState('')

  // Produtos do marketplace
  const [products, setProducts] = useState([])
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [productsError, setProductsError] = useState('')

  // Técnicas / Recomendações
  const [techniques, setTechniques] = useState([])
  const [loadingTechniques, setLoadingTechniques] = useState(false)

  // Edição — pré-preenchido imediatamente a partir do cache local
  const [editForm, setEditForm] = useState(() => {
    const c = getUserCache()
    const nameParts = (c.name || '').split(' ')
    return {
      first_name: nameParts[0] || '',
      last_name:  nameParts.slice(1).join(' ') || '',
      username:   c.username || '',
      email:      c.email    || '',
      gender:     c.gender   || '',
      contact:    c.contact  || '',
      location:   c.districtName || '',
      foto_perfil: null,
    }
  })
  const [editFotoPreview, setEditFotoPreview] = useState(() => getUserCache().foto || null)
  const [editLoading, setEditLoading] = useState(false)
  const [editError, setEditError] = useState('')
  const [editSuccess, setEditSuccess] = useState('')

  // Producer / Seller profiles — pré-preenchido do cache enquanto API não responde
  const [producerProfile, setProducerProfile] = useState(() => {
    const c = getUserCache()
    if (c.role?.toLowerCase() !== 'producer') return null
    return { contact: c.contact || '', farm_address: c.farmAddress || '' }
  })
  const [sellerProfile, setSellerProfile] = useState(() => {
    const c = getUserCache()
    if (c.role?.toLowerCase() !== 'seller') return null
    return {
      contact:       c.contact     || '',
      store_name:    c.storeName   || '',
      store_address: c.storeAddress || '',
      nuit:          c.nuit        || '',
      seller_type:   c.sellerType  || 'INDIVIDUAL',
    }
  })
  const [psLoading, setPsLoading] = useState(false)
  const [psError, setPsError] = useState('')
  const [upgradeReq, setUpgradeReq] = useState(null)
  const [upgradeLoading, setUpgradeLoading] = useState(false)
  const [upgradeContact, setUpgradeContact] = useState('')
  const [upgradeFarmAddress, setUpgradeFarmAddress] = useState('')
  // Bloco B — Mudar de perfil (NORMAL -> Produtor/Vendedor)
  const [upgradeRoleChoice, setUpgradeRoleChoice] = useState(null) // null | 'producer' | 'seller'
  const [sellerUpgradeForm, setSellerUpgradeForm] = useState({ seller_type: 'INDIVIDUAL', store_name: '', nuit: '', contact: '', store_address: '' })
  const [sellerUpgradeError, setSellerUpgradeError] = useState('')
  const [sellerUpgradeLoading, setSellerUpgradeLoading] = useState(false)

  // Senha
  const [pwForm, setPwForm] = useState({ old_password: '', new_password: '', confirm: '' })
  const [pwLoading, setPwLoading] = useState(false)
  const [pwError, setPwError] = useState('')
  const [pwSuccess, setPwSuccess] = useState('')

  const myId = localStorage.getItem('userId')
  const token = localStorage.getItem('access_token')
  const isOwnProfile = !id || String(id) === String(myId)
  const profileId = id || myId
  const profileLoadRef = useRef(false)

  useEffect(() => {
    if (!isOwnProfile) return
    const params = new URLSearchParams(location.search)
    const tab = params.get('tab')
    const validTabs = ['posts', 'produtos', 'info', 'edit', 'password', 'settings']
    if (tab && validTabs.includes(tab)) {
      setActiveTab(tab)
    }
  }, [location.search, isOwnProfile])

  const isAuthorized = profile && (
    ['PRODUCER', 'SELLER', 'ADMIN'].includes((profile.role || '').toUpperCase())
  )

  useEffect(() => {
    if (!profile) return
    const roleUp = (profile.role || localStorage.getItem('userRole') || '').toUpperCase()
    const normalOwnProfile = isOwnProfile && (roleUp === 'NORMAL' || roleUp === 'USER')
    // O vendedor só vê aqui a "situação do mercado" (os seus produtos), sem
    // edição nenhuma — para editar dados/loja, tem de ir ao Painel.
    const sellerOwnProfile = isOwnProfile && roleUp === 'SELLER'
    const availableTabs = normalOwnProfile
      ? ['settings']
      : sellerOwnProfile
        ? ['produtos']
        : isOwnProfile
          ? ['posts', 'produtos', 'recomendacoes', 'settings']
          : ['posts', 'produtos', 'recomendacoes', 'info']
    if (!availableTabs.includes(activeTab) && !activeTab.startsWith('settings_')) {
      setActiveTab(availableTabs[0])
    }
  }, [activeTab, isOwnProfile, profile])

  const { dark, setDark } = useTheme()
  const [myConnections, setMyConnections] = useState(getConnections())

  useEffect(() => {
    if (profileLoadRef.current) return
    profileLoadRef.current = true
    const bootstrap = async () => {
      const profileData = await loadProfile()
      if (isOwnProfile) await loadProducerSeller(profileData)
    }
    bootstrap()
  }, [id])

  const loadProducerSeller = async (currentProfile = null) => {
    setPsLoading(true); setPsError('')
    try {
      const localRole = (localStorage.getItem('userRole') || '').toUpperCase()
      const role = (currentProfile?.role || profile?.role || localRole || '').toUpperCase()
      const prod = role === 'PRODUCER'
        ? await api.getProducerProfile().catch(() => null)
        : null
      const sell = role === 'SELLER'
        ? await api.getSellerProfile().catch(() => null)
        : null
      // Sobrepõe o estado de cache com dados frescos da API
      if (prod) {
        setProducerProfile(prod)
        setUserCache({ contact: prod.contact || '', farmAddress: prod.farm_address || '' })
        // Preenche contacto no formulário de edição se ainda estava vazio
        if (prod.contact) setEditForm(prev => ({ ...prev, contact: prev.contact || prod.contact }))
      }
      if (sell) {
        setSellerProfile(sell)
        setUserCache({ contact: sell.contact || '', storeName: sell.store_name || '', storeAddress: sell.store_address || '', nuit: sell.nuit || '', sellerType: sell.seller_type || '' })
        if (sell.contact) setEditForm(prev => ({ ...prev, contact: prev.contact || sell.contact }))
      }
      if (!prod && !sell) {
        setProducerProfile(null)
        setSellerProfile(null)
      }
      // Só carregar o estado do pedido de upgrade para utilizadores normais
      if (role !== 'PRODUCER' && role !== 'SELLER') {
        if (localRole !== 'PRODUCER' && localRole !== 'SELLER') {
          try {
            const st = await api.getUpgradeStatus()
            setUpgradeReq(st || null)
          } catch (_) {
            setUpgradeReq(null)
          }
        } else {
          setUpgradeReq(null)
        }
      } else {
        setUpgradeReq(null)
      }
    } catch (err) {
      setPsError('Erro ao carregar perfis complementares')
    } finally { setPsLoading(false) }
  }

  // POST /users/upgrade-role/ — muda logo o papel da conta (sem aprovação de
  // admin, ao contrário do antigo fluxo de pedido/estado). Ao ter sucesso,
  // recarrega a app para todos os componentes (menu, sidebar, rotas) lerem o
  // novo userRole a partir do zero.
  const handleUpgradeSubmit = async (e) => {
    e.preventDefault(); setUpgradeLoading(true); setPsError('')
    try {
      await api.upgradeRole({ role: 'PRODUCER', contact: upgradeContact.trim(), farm_address: upgradeFarmAddress.trim() })
      localStorage.setItem('userRole', 'producer')
      addNotification({ type: 'upgrade_request', message: 'A tua conta passou a Produtor.', icon: 'bi-arrow-up-circle' }, true)
      window.location.href = '/profile'
    } catch (err) {
      setPsError(err?.data ? Object.entries(err.data).map(([k,v]) => Array.isArray(v)?v.join(', '):v).join(' | ') : (err?.message || 'Erro ao mudar de perfil'))
      setUpgradeLoading(false)
    }
  }

  const handleSellerUpgradeSubmit = async (e) => {
    e.preventDefault()
    setSellerUpgradeError('')
    const phone = sellerUpgradeForm.contact.trim().replace(/\s+/g, '')
    if (!sellerUpgradeForm.store_name.trim()) return setSellerUpgradeError('O nome da loja é obrigatório.')
    if (!/^\+?\d{8,15}$/.test(phone)) return setSellerUpgradeError('Formato de contacto inválido. Ex: +258841234567')
    if (!sellerUpgradeForm.store_address.trim()) return setSellerUpgradeError('O endereço da loja é obrigatório.')
    // NUIT obrigatório para empresa e cooperativa (o backend recusa sem ele).
    const nuit = sellerUpgradeForm.nuit.replace(/[\s.-]/g, '')
    if (!nuit && ['COMPANY', 'COOPERATIVE'].includes(sellerUpgradeForm.seller_type)) return setSellerUpgradeError('O NUIT é obrigatório para empresas e cooperativas.')
    if (nuit && !/^\d{9}$/.test(nuit)) return setSellerUpgradeError('NUIT inválido. Deve conter 9 dígitos numéricos.')
    setSellerUpgradeLoading(true)
    try {
      await api.upgradeRole({
        role: 'SELLER',
        seller_type: sellerUpgradeForm.seller_type,
        store_name: sellerUpgradeForm.store_name.trim(),
        contact: phone,
        store_address: sellerUpgradeForm.store_address.trim(),
        ...(nuit ? { nuit } : {}),
      })
      localStorage.setItem('userRole', 'seller')
      addNotification({ type: 'upgrade_request', message: 'A tua conta passou a Vendedor.', icon: 'bi-arrow-up-circle' }, true)
      window.location.href = '/profile'
    } catch (err) {
      setSellerUpgradeError(err?.data ? Object.entries(err.data).map(([k,v]) => Array.isArray(v)?v.join(', '):v).join(' | ') : (err?.message || 'Erro ao mudar de perfil'))
      setSellerUpgradeLoading(false)
    }
  }

  useEffect(() => {
    if (!profile) return
    if (activeTab === 'posts') loadPosts()
    if (activeTab === 'produtos') loadProducts()
    if (activeTab === 'recomendacoes') loadTechniques()
  }, [activeTab, profile])

  const loadProfile = async () => {
    setLoading(true)
    try {
      const raw = isOwnProfile
        ? await api.getFullProfile().catch(async () => await api.getUserProfile())
        : await api.getUserPublicProfile(id)
      // getFullProfile() devolve { user: {...}, producer_profile, seller_profile } — os
      // outros dois endpoints devolvem o utilizador diretamente (achatado).
      const data = raw?.user || raw
      setProfile(data)
      // Actualiza o formulário com dados frescos da API (sobrepõe o cache inicial)
      const contactFromApi = data.contact || data.telefone || data.phone || ''
      setEditForm(prev => ({
        first_name:  data.first_name  || prev.first_name  || '',
        last_name:   data.last_name   || prev.last_name   || '',
        username:    data.username    || prev.username    || '',
        email:       data.email       || prev.email       || '',
        gender:      data.gender      || prev.gender      || '',
        contact:     contactFromApi   || prev.contact     || '',
        location:    data.district?.name || data.location || prev.location || '',
        foto_perfil: null,
      }))
      const foto = data.profile_photo || data.foto_perfil
      // O cache local (userCache) representa o UTILIZADOR AUTENTICADO — só pode
      // ser actualizado com os próprios dados. Escrever aqui sem esta condição
      // sobrepunha o nome/foto/contacto de quem quer que se estivesse a ver
      // (ex: abrir o perfil da Mércia fazia a app inteira "vestir" a foto e o
      // nome dela até a página ser recarregada).
      if (isOwnProfile) {
        if (foto) setEditFotoPreview(foto)
        setUserCache({
          name:         `${data.first_name || ''} ${data.last_name || ''}`.trim(),
          email:        data.email    || '',
          username:     data.username || '',
          gender:       data.gender   || '',
          contact:      contactFromApi,
          districtId:   String(data.district?.id   || ''),
          districtName: data.district?.name || data.distrito?.nome || '',
          provinceId:   String(data.district?.province?.id   || ''),
          provinceName: data.district?.province?.name || data.district?.provincia?.nome || '',
          foto:         foto || '',
        })
      }
      return data
    } catch (err) {
      console.error(err)
      return null
    } finally { setLoading(false) }
  }

  const normalizeText = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')

  // GET /feed/posts/?author=<id> — filtro documentado pela API.
  const loadPosts = async () => {
    setLoadingPosts(true); setPostsError('')
    try {
      const data = await api.getFeedPosts(profileId ? { author: profileId } : {})
      const list = Array.isArray(data) ? data : (data?.results || [])
      setPosts(list)
    } catch (err) { setPostsError('Erro ao carregar publicações. Tente novamente.'); setPosts([]) }
    finally { setLoadingPosts(false) }
  }

  const normalizeProduct = (p) => ({
    id:        p.id,
    nome:      p.name  || p.nome  || '',
    preco:     p.price || p.preco || '0',
    foto:      resolveProductPhoto(p),
    seller_id: p.seller?.id ?? p.seller_id ?? p.vendedor_id ?? p.user_id ?? p.owner_id ?? null,
    vendedor:  p.seller
      ? `${p.seller.first_name || ''} ${p.seller.last_name || ''}`.trim()
      : (p.vendedor || ''),
  })

  // GET /marketplace/products/?seller=<id> — filtro documentado pela API.
  const loadProducts = async () => {
    setLoadingProducts(true); setProductsError('')
    try {
      const targetId = profileId || localStorage.getItem('userId')
      if (!targetId) { setProducts([]); return }

      if (isOwnProfile) {
        // Endpoint dedicado GET /feed/posts/my-products/ — mais direto para o próprio.
        const data = await api.getMyLinkableProducts().catch(() => null)
        const list = data ? (Array.isArray(data) ? data : (data.results || [])) : []
        setProducts(list.map(normalizeProduct))
        return
      }

      const data = await api.getProducts({ seller: targetId })
      const list = Array.isArray(data) ? data : (data?.results || [])
      setProducts(list.map(normalizeProduct))
    } catch (err) { setProductsError('Erro ao carregar produtos. Tente novamente.'); setProducts([]) }
    finally { setLoadingProducts(false) }
  }

  const loadTechniques = async () => {
    setLoadingTechniques(true)
    try {
      const targetId = profileId || localStorage.getItem('userId')
      const data = await api.getTechniques().catch(() => null)
      const all = Array.isArray(data) ? data : (data?.results || [])
      const filtered = targetId
        ? all.filter(t => {
            const aid = t.autor?.id ?? t.author?.id ?? t.autor_id ?? t.author_id ?? t.created_by?.id ?? t.created_by
            return aid && String(aid) === String(targetId)
          })
        : all
      setTechniques(filtered)
    } catch (err) { setTechniques([]) }
    finally { setLoadingTechniques(false) }
  }

  const handleEditSubmit = async (e) => {
    e.preventDefault()
    setEditLoading(true); setEditError(''); setEditSuccess('')
    try {
      let updated
      if (editForm.foto_perfil) {
        const fd = new FormData()
        fd.append('first_name', editForm.first_name.trim())
        fd.append('last_name', editForm.last_name.trim())
        fd.append('profile_photo', editForm.foto_perfil)
        updated = await api.updateUserProfile(fd)
      } else {
        updated = await api.updateUserProfile({
          first_name: editForm.first_name.trim(),
          last_name: editForm.last_name.trim(),
        })
      }
      setProfile(prev => ({ ...prev, ...updated }))
      if (updated.profile_photo || updated.foto_perfil) {
        const foto = updated.profile_photo || updated.foto_perfil
        setEditFotoPreview(foto)
        localStorage.setItem('userFoto', foto)
      }
      const fullName = `${updated.first_name || ''} ${updated.last_name || ''}`.trim()
      if (fullName) localStorage.setItem('userName', fullName)
      if (editForm.contact) setUserCache({ contact: editForm.contact })
      setEditSuccess('Perfil atualizado com sucesso.')
    } catch (err) { setEditError(err?.message || 'Erro ao atualizar.') }
    finally { setEditLoading(false) }
  }

  const handleProducerSubmit = async (e) => {
    e.preventDefault(); setPsError('')
    try {
      const payload = {
        contact: producerProfile?.contact || '',
        farm_address: producerProfile?.farm_address || ''
      }
      const updated = await api.updateProducerProfile(payload)
      setProducerProfile(updated)
      setUserCache({ contact: updated.contact || '', farmAddress: updated.farm_address || '' })
      setEditSuccess('Perfil de produtor atualizado com sucesso.')
    } catch (err) { setPsError(err?.message || 'Erro ao atualizar perfil de produtor.') }
  }

  const handleSellerSubmit = async (e) => {
    e.preventDefault(); setPsError('')
    try {
      const payload = {
        seller_type: sellerProfile?.seller_type || 'INDIVIDUAL',
        store_name: sellerProfile?.store_name || '',
        nuit: sellerProfile?.nuit || undefined,
        contact: sellerProfile?.contact || '',
        store_address: sellerProfile?.store_address || ''
      }
      const updated = await api.updateSellerProfile(payload)
      setSellerProfile(updated)
      setUserCache({ contact: updated.contact || '', storeName: updated.store_name || '', storeAddress: updated.store_address || '', nuit: updated.nuit || '', sellerType: updated.seller_type || '' })
      setEditSuccess('Perfil de vendedor atualizado com sucesso.')
    } catch (err) { setPsError(err?.message || 'Erro ao atualizar perfil de vendedor.') }
  }

  const handlePasswordSubmit = async (e) => {
    e.preventDefault(); setPwError(''); setPwSuccess('')
    if (pwForm.new_password !== pwForm.confirm) return setPwError('As senhas não coincidem.')
    if (pwForm.new_password.length < 8) return setPwError('Mínimo 8 caracteres.')
    setPwLoading(true)
    try { await api.changePassword(pwForm.old_password, pwForm.new_password); setPwSuccess('Senha alterada.'); setPwForm({ old_password: '', new_password: '', confirm: '' }) }
    catch (err) { setPwError(err?.message || 'Erro ao alterar senha.') }
    finally { setPwLoading(false) }
  }

  const handleLogout = () => { localStorage.clear(); navigate('/login') }

  // Determinar role a partir do campo role da API (NORMAL/PRODUCER/SELLER/ADMIN)
  const getRoleLabel = (p) => {
    if (!p) return 'Utilizador'
    const role = (p.role || '').toUpperCase()
    if (role === 'ADMIN') return 'Administrador'
    if (role === 'PRODUCER') return 'Produtor'
    if (role === 'SELLER') return 'Vendedor'
    return 'Utilizador'
  }
  const getRoleColor = (p) => {
    if (!p) return 'bg-gray-100 text-gray-600'
    const role = (p.role || '').toUpperCase()
    if (role === 'ADMIN') return 'bg-red-100 text-red-700'
    if (role === 'PRODUCER') return 'bg-green-100 text-green-700'
    if (role === 'SELLER') return 'bg-blue-100 text-blue-700'
    return 'bg-gray-100 text-gray-600'
  }

  const initials = profile ? `${profile.first_name?.charAt(0) || ''}${profile.last_name?.charAt(0) || ''}`.toUpperCase() || '?' : '?'

  if (loading) return <div className="min-h-screen flex items-center justify-center"><LoadingPlant /></div>
  if (!profile) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <p className="text-gray-600 mb-4">Utilizador não encontrado</p>
        <button onClick={() => navigate(-1)} className="btn-primary text-white px-6 py-2 rounded-xl">Voltar</button>
      </div>
    </div>
  )

  // Tabs disponíveis — Feed, Mercado e Recomendações só fazem sentido para
  // quem pode publicar nesses sítios (produtor/vendedor). Um utilizador NORMAL
  // nunca tem posts, produtos ou técnicas próprias, por isso no seu próprio
  // perfil só vê Definições (onde também está o pedido de upgrade de conta).
  const profileRoleUpper = (profile.role || localStorage.getItem('userRole') || '').toUpperCase()
  const isNormalOwnProfile = isOwnProfile && (profileRoleUpper === 'NORMAL' || profileRoleUpper === 'USER')
  // Vendedor: este ecrã (fora do Painel) é só para ver a situação do mercado —
  // sem separador de Definições/edição. Para editar dados ou a loja, o
  // caminho é o Painel (SellerDashboardProfile), não aqui.
  const isSellerOwnProfile = isOwnProfile && profileRoleUpper === 'SELLER'

  const tabs = isNormalOwnProfile
    ? [
        { id: 'settings',      label: 'Definições',     icon: 'bi-gear' },
      ]
    : isSellerOwnProfile
      ? [
          { id: 'produtos',      label: 'Mercado',        icon: 'bi-shop' },
        ]
      : isOwnProfile
        ? [
            { id: 'posts',         label: 'Feed',           icon: 'bi-grid-3x3' },
            { id: 'produtos',      label: 'Mercado',        icon: 'bi-shop' },
            { id: 'recomendacoes', label: 'Recomendações',  icon: 'bi-lightbulb' },
            { id: 'settings',      label: 'Definições',     icon: 'bi-gear' },
          ]
        : [
            { id: 'posts',         label: 'Feed',           icon: 'bi-grid-3x3' },
            { id: 'produtos',      label: 'Mercado',        icon: 'bi-shop' },
            { id: 'recomendacoes', label: 'Recomendações',  icon: 'bi-lightbulb' },
            { id: 'info',          label: 'Info',           icon: 'bi-person' },
          ]

  return (
    <div className="min-h-screen bg-[#F8FAF8] flex">
      <DesktopSidebar />
      <div className="flex-1 min-w-0">
        <header className="glass-effect sticky top-0 z-40 border-b border-gray-100 lg:hidden">
          <div className="max-w-2xl mx-auto px-4 py-3" />
        </header>

        <main className="max-w-4xl mx-auto px-4 py-6 pb-24 lg:pb-6">
          <div className="flex gap-6 items-start">
            {/* LEFT — sticky profile card */}
            <div className="hidden lg:block w-72 flex-shrink-0 sticky top-20">
              {/* Card de perfil */}
              <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 mb-4">
                <div className="flex flex-col items-center text-center">
                  {(profile.profile_photo || profile.foto_perfil) ? (
                    <img src={resolveMediaUrl(profile.profile_photo || profile.foto_perfil)} alt={initials}
                      className="w-24 h-24 rounded-full object-cover shadow-lg mb-3 border-4 border-green-100" />
                  ) : (
                    <div className="w-24 h-24 rounded-full avatar-gradient flex items-center justify-center text-white text-4xl font-bold shadow-lg mb-3">
                      {initials}
                    </div>
                  )}
                  <h1 className="text-lg font-black text-gray-900 mb-0.5">
                    {`${profile.first_name || ''} ${profile.last_name || ''}`.trim() || profile.username || 'Utilizador'}
                  </h1>
                  {profile.email && <p className="text-gray-400 text-xs mb-2">{profile.email}</p>}

                  {/* Apenas os campos fornecidos no registo são mostrados */}
                  <div className="w-full text-left mt-2 space-y-2">
                    {profile.username && (
                      <div className="text-xs text-gray-500">Nome de utilizador: <span className="font-medium text-gray-800">{profile.username}</span></div>
                    )}
                    {(profile.contact || profile.telefone || profile.phone) && (
                      <div className="text-xs text-gray-500">Contacto: <span className="font-medium text-gray-800">{profile.contact || profile.telefone || profile.phone}</span></div>
                    )}
                    {(profile.district?.name || profile.distrito?.nome || profile.location) && (
                      <div className="text-xs text-gray-500">Localização: <span className="font-medium text-gray-800">{profile.district?.name || profile.distrito?.nome || profile.location}</span></div>
                    )}
                  </div>
                </div>
              </div>

              {/* Tabs no lado esquerdo — desktop */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                {tabs.map(tab => (
                  <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                    className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold transition-all border-b border-gray-50 last:border-0 ${
                      activeTab === tab.id ? 'bg-green-50 text-green-700 border-l-2 border-l-green-500' : 'text-gray-600 hover:bg-gray-50'
                    }`}>
                    <i className={`${tab.icon} text-base`}></i>
                    <span>{tab.label}</span>
                    {activeTab === tab.id && <i className="bi bi-chevron-right ml-auto text-green-500 text-xs"></i>}
                  </button>
                ))}
              </div>
            </div>

            {/* RIGHT — scrollable content */}
            <div className="flex-1 min-w-0 space-y-4">
              {/* Mobile: card de perfil compacto */}
              <div className="lg:hidden bg-white rounded-3xl p-5 shadow-sm border border-gray-100">
                {isOwnProfile && (
                  <div className="flex justify-end mb-2">
                    <button onClick={handleLogout}
                      className="tap flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-50 text-red-600 text-xs font-bold hover:bg-red-100 transition-colors">
                      <i className="bi bi-box-arrow-right"></i> Sair
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-4">
                  {(profile.profile_photo || profile.foto_perfil) ? (
                    <img src={resolveMediaUrl(profile.profile_photo || profile.foto_perfil)} alt={initials}
                      className="w-16 h-16 rounded-full object-cover flex-shrink-0 shadow-lg border-2 border-green-100" />
                  ) : (
                    <div className="w-16 h-16 rounded-full avatar-gradient flex items-center justify-center text-white text-2xl font-bold flex-shrink-0 shadow-lg">
                      {initials}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h1 className="text-base font-black text-gray-900 truncate">
                      {`${profile.first_name || ''} ${profile.last_name || ''}`.trim() || profile.username || 'Utilizador'}
                    </h1>
                    {profile.email && <p className="text-gray-400 text-xs truncate">{profile.email}</p>}
                    <div className="mt-1 text-xs text-gray-500">
                      {profile.username && <div>Nome de utilizador: <span className="font-medium text-gray-800">{profile.username}</span></div>}
                      {(profile.contact || profile.telefone || profile.phone) && <div>Contacto: <span className="font-medium text-gray-800">{profile.contact || profile.telefone || profile.phone}</span></div>}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile: tabs horizontais */}
              <div className="lg:hidden flex gap-1 bg-white rounded-2xl p-1 shadow-sm border border-gray-100 overflow-x-auto">
                {tabs.map(tab => (
                  <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                    className={`flex-1 min-w-fit py-3 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-all ${
                      activeTab === tab.id ? 'bg-green-600 text-white shadow' : 'text-gray-500 hover:bg-gray-50'
                    }`}>
                    <i className={tab.icon}></i> {tab.label}
                  </button>
                ))}
              </div>
              {/* Tab content starts here */}

              {/* Tab: Publicações do Feed */}
          {activeTab === 'posts' && (
            <div>
              {postsError && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-3 text-sm flex items-center gap-2">
                  <i className="bi bi-exclamation-circle-fill flex-shrink-0"></i>
                  <span>{postsError}</span>
                  <button onClick={loadPosts} className="ml-auto underline text-xs">Tentar novamente</button>
                </div>
              )}
              {loadingPosts ? <LoadingPlant /> : posts.length === 0 && !postsError ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-3">
                    <i className="bi bi-journal-text text-3xl text-gray-300"></i>
                  </div>
                  <p className="text-gray-500 text-sm">Nenhuma publicação ainda</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {posts.map(post => {
                    // A API devolve as fotos do post no array `photos` (até 5) —
                    // post.imagem/post.image sozinhos nunca existem nesse formato.
                    const photosRaw = post.photos || post.images || post.imagens || post.fotos
                    const postImages = Array.isArray(photosRaw) && photosRaw.length > 0
                      ? photosRaw.map(item => resolveMediaUrl(typeof item === 'string' ? item : (item?.image || item?.imagem || item?.url || item?.foto))).filter(Boolean)
                      : (resolveMediaUrl(post.imagem || post.image) ? [resolveMediaUrl(post.imagem || post.image)] : [])
                    return (
                      <div key={post.id} className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100">
                        {/* Header */}
                        <div className="flex items-center gap-3 px-4 py-3">
                          <Avatar name={profile.nome_completo || `${profile.first_name} ${profile.last_name}`.trim()} foto={profile.profile_photo || profile.foto_perfil} size="sm" />
                          <div>
                            <p className="font-bold text-gray-900 text-sm">{profile.nome_completo || `${profile.first_name} ${profile.last_name}`.trim()}</p>
                            <p className="text-xs text-gray-400">
                              {post.criado_em || post.created_at ? new Date(post.criado_em || post.created_at).toLocaleDateString('pt-PT') : ''}
                            </p>
                          </div>
                        </div>

                        {/* Conteúdo */}
                        <div className="px-4 pb-3">
                          {(post.titulo || post.title) && <p className="font-bold text-gray-900 text-sm mb-1">{post.titulo || post.title}</p>}
                          <p className="text-gray-600 text-sm leading-relaxed line-clamp-3">{post.content || post.conteudo || post.body}</p>
                        </div>

                        {/* Imagens */}
                        {postImages.length > 0 && (
                          <PhotoGrid images={postImages} alt={post.titulo || post.title} onOpen={() => navigate(`/post/${post.id}`)} />
                        )}

                        {/* Acções */}
                        <div className="border-t border-gray-100 px-2 py-1 flex items-center">
                          <button
                            onClick={() => navigate(`/post/${post.id}`)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-gray-50 text-gray-500 text-sm font-semibold">
                            <i className="bi bi-hand-thumbs-up text-lg"></i> Gostar
                          </button>
                          <button
                            onClick={() => navigate(`/post/${post.id}`)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-gray-50 text-gray-500 text-sm font-semibold">
                            <i className="bi bi-chat text-lg"></i> Comentar
                          </button>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(window.location.origin + '/post/' + post.id)
                              alert('Link copiado!')
                            }}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl hover:bg-gray-50 text-gray-500 text-sm font-semibold">
                            <i className="bi bi-share text-lg"></i> Partilhar
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab: Produtos do Marketplace */}
          {activeTab === 'produtos' && (
            <div>
              {isSellerOwnProfile && (
                <div className="bg-blue-50 border border-blue-100 text-blue-700 px-4 py-3 rounded-xl mb-3 text-sm flex items-center gap-3">
                  <i className="bi bi-info-circle-fill flex-shrink-0"></i>
                  <span className="flex-1">Aqui só podes ver a situação do teu mercado. Para editar produtos, dados ou a loja, usa o teu Painel.</span>
                  <button onClick={() => navigate(getDashboardPath('', 'seller'))}
                    className="flex-shrink-0 whitespace-nowrap font-semibold underline">
                    Ir ao Painel
                  </button>
                </div>
              )}
              {productsError && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-3 text-sm flex items-center gap-2">
                  <i className="bi bi-exclamation-circle-fill flex-shrink-0"></i>
                  <span>{productsError}</span>
                  <button onClick={loadProducts} className="ml-auto underline text-xs">Tentar novamente</button>
                </div>
              )}
              {loadingProducts ? <LoadingPlant /> : products.length === 0 && !productsError ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-3">
                    <i className="bi bi-shop text-3xl text-gray-300"></i>
                  </div>
                  <p className="text-gray-500 text-sm">Nenhum produto publicado</p>
                  {isOwnProfile && !isSellerOwnProfile && (
                    <button onClick={() => navigate('/create-product')} className="mt-3 btn-primary text-white px-5 py-2 rounded-xl text-sm font-semibold">
                      Publicar produto
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  {products.map(p => (
                    <div key={p.id} className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100 cursor-pointer hover:shadow-lg transition-all hover:-translate-y-1"
                      onClick={() => navigate(`/product/${p.id}`)}>
                      {p.foto
                        ? <img src={p.foto} alt={p.nome} className="w-full h-44 object-cover" onError={e => { e.target.style.display='none'; e.target.nextSibling.style.display='flex' }} />
                        : null}
                      <div className={`w-full h-44 bg-gradient-to-br from-green-50 to-green-100 items-center justify-center ${p.foto ? 'hidden' : 'flex'}`}>
                        <i className="bi bi-image text-4xl text-green-300"></i>
                      </div>
                      <div className="p-3">
                        <p className="font-bold text-gray-900 text-sm line-clamp-2 leading-tight">{p.nome}</p>
                        <p className="text-green-700 font-black text-base mt-1">{p.preco} MZN</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab: Recomendações / Técnicas */}
          {activeTab === 'recomendacoes' && (
            <div>
              {loadingTechniques ? <LoadingPlant /> : techniques.length === 0 ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-3">
                    <i className="bi bi-lightbulb text-3xl text-gray-300"></i>
                  </div>
                  <p className="text-gray-500 text-sm">Nenhuma recomendação publicada</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {techniques.map(t => {
                    const img = resolveMediaUrl(t.imagem || t.image || t.foto || t.photo)
                    const nome = t.nome || t.titulo || t.title || t.name || 'Sem título'
                    const desc = t.descricao || t.description || t.conteudo || t.body || ''
                    const categoria = t.categoria || t.category || t.tipo || t.type || ''
                    return (
                      <div key={t.id}
                        className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100 cursor-pointer hover:shadow-md transition-all"
                        onClick={() => navigate(`/technique/${t.id}`)}>
                        {img && <img src={img} alt={nome} className="w-full h-40 object-cover" />}
                        <div className="p-4">
                          {categoria && (
                            <span className="inline-block mb-2 px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-semibold">{categoria}</span>
                          )}
                          <p className="font-bold text-gray-900 text-sm mb-1">{nome}</p>
                          {desc && <p className="text-gray-500 text-sm line-clamp-2">{desc}</p>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab: Info */}
          {activeTab === 'info' && (
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-3">
              <h2 className="font-bold text-gray-800">Informações</h2>
              {[
                { label: 'Nome', value: `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || profile.username || 'Utilizador' },
                ...(isOwnProfile ? [{ label: 'Email', value: profile.email }] : []),
                { label: 'Tipo', value: getRoleLabel(profile), badge: getRoleColor(profile) },
                { label: 'Pode vender', value: (profile.can_sell || getRoleLabel(profile) === 'Produtor') ? 'Sim' : 'Não' },
              ].map(({ label, value, badge }) => (
                <div key={label} className="flex justify-between items-center py-2 border-b border-gray-100 last:border-0">
                  <span className="text-gray-500 text-sm">{label}</span>
                  {badge
                    ? <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${badge}`}>{value}</span>
                    : <span className="font-medium text-gray-800 text-sm">{value}</span>}
                </div>
              ))}
            </div>
          )}

          {/* Tab: Editar (só próprio) */}
          {activeTab === 'edit' && isOwnProfile && (
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <h2 className="font-bold text-gray-800 mb-4">Editar perfil</h2>
              {editError && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl mb-3 text-sm">{editError}</div>}
              {editSuccess && <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-xl mb-3 text-sm">{editSuccess}</div>}
              <form onSubmit={handleEditSubmit} className="space-y-3">
                {/* Foto de perfil */}
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-sm">Foto de perfil</label>
                  <div className="flex items-center gap-3">
                    {editFotoPreview ? (
                      <img src={editFotoPreview} alt="foto" className="w-14 h-14 rounded-full object-cover border-2 border-green-200" />
                    ) : (
                      <div className="w-14 h-14 rounded-full avatar-gradient flex items-center justify-center text-white font-bold text-xl">{initials}</div>
                    )}
                    <label className="flex items-center gap-2 px-3 py-2 border-2 border-dashed border-gray-200 rounded-xl cursor-pointer hover:border-green-400 hover:bg-green-50 transition-all text-sm text-gray-500">
                      <i className="bi bi-camera text-green-600"></i>
                      {editFotoPreview ? 'Trocar foto' : 'Adicionar foto'}
                      <input type="file" accept="image/*" className="hidden"
                        onChange={async e => {
                          const f = e.target.files[0]
                          if (!f) return
                          const compressed = await compressImage(f)
                          setEditForm(p => ({ ...p, foto_perfil: compressed }))
                          const r = new FileReader(); r.onloadend = () => setEditFotoPreview(r.result); r.readAsDataURL(compressed)
                        }} />
                    </label>
                  </div>
                </div>
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-sm">Primeiro nome</label>
                  <input type="text" value={editForm.first_name} onChange={e => setEditForm(p => ({ ...p, first_name: e.target.value }))} className="form-input w-full px-3 py-2.5 rounded-xl text-sm" />
                </div>
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-sm">Apelido</label>
                  <input type="text" value={editForm.last_name} onChange={e => setEditForm(p => ({ ...p, last_name: e.target.value }))} className="form-input w-full px-3 py-2.5 rounded-xl text-sm" />
                </div>
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-sm">Username</label>
                  <input type="text" value={editForm.username} onChange={e => setEditForm(p => ({ ...p, username: e.target.value }))} className="form-input w-full px-3 py-2.5 rounded-xl text-sm" placeholder="@username" />
                </div>
                <button type="submit" disabled={editLoading} className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm disabled:opacity-50">
                  {editLoading ? 'A guardar...' : 'Guardar alterações'}
                </button>
              </form>
              {/* Producer / Seller editors (se aplicável) */}
              {producerProfile && (
                <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 mt-4">
                  <h3 className="font-bold mb-3">Perfil de Produtor</h3>
                  <form onSubmit={handleProducerSubmit} className="space-y-3">
                    <FieldInput label="Contacto (telefone)" value={producerProfile.contact || ''} onChange={e => setProducerProfile(p => ({ ...p, contact: e.target.value }))} placeholder="+258841234567" />
                    <FieldInput label="Endereço da exploração" value={producerProfile.farm_address || ''} onChange={e => setProducerProfile(p => ({ ...p, farm_address: e.target.value }))} placeholder="Bairro Central" />
                    <button type="submit" className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm">Guardar Produtor</button>
                  </form>
                </div>
              )}

              {sellerProfile && (
                <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 mt-4">
                  <h3 className="font-bold mb-3">Perfil de Vendedor</h3>
                  <form onSubmit={handleSellerSubmit} className="space-y-3">
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-sm">Tipo de vendedor</label>
                      <FieldSelect value={sellerProfile.seller_type || 'INDIVIDUAL'} onChange={e => setSellerProfile(p => ({ ...p, seller_type: e.target.value }))} options={[{value:'INDIVIDUAL',label:'Individual'},{value:'COMPANY',label:'Empresa'},{value:'COOPERATIVE',label:'Cooperativa'}]} placeholder="Selecione" />
                    </div>
                    <FieldInput label="Nome da loja" value={sellerProfile.store_name || ''} onChange={e => setSellerProfile(p => ({ ...p, store_name: e.target.value }))} placeholder="Loja do Carlos" />
                    <FieldInput label="NUIT" value={sellerProfile.nuit || ''} onChange={e => setSellerProfile(p => ({ ...p, nuit: e.target.value }))} placeholder="123456789" />
                    <FieldInput label="Contacto (telefone)" value={sellerProfile.contact || ''} onChange={e => setSellerProfile(p => ({ ...p, contact: e.target.value }))} placeholder="+258841234567" />
                    <FieldInput label="Endereço da loja" value={sellerProfile.store_address || ''} onChange={e => setSellerProfile(p => ({ ...p, store_address: e.target.value }))} placeholder="Av. Eduardo Mondlane" />
                    <button type="submit" className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm">Guardar Vendedor</button>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* Tab: Senha (só próprio) */}
          {activeTab === 'password' && isOwnProfile && (
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <h2 className="font-bold text-gray-800 mb-4">Alterar senha</h2>
              {pwError && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl mb-3 text-sm">{pwError}</div>}
              {pwSuccess && <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-xl mb-3 text-sm">{pwSuccess}</div>}
              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                {[
                  { label: 'Senha atual', key: 'old_password', placeholder: '••••••••' },
                  { label: 'Nova senha', key: 'new_password', placeholder: 'Mínimo 8 caracteres' },
                  { label: 'Confirmar nova senha', key: 'confirm', placeholder: 'Repita a nova senha' },
                ].map(({ label, key, placeholder }) => (
                  <div key={key}>
                    <label className="block text-gray-700 font-medium mb-1 text-sm">{label}</label>
                    <input type="password" value={pwForm[key]} onChange={e => setPwForm(p => ({ ...p, [key]: e.target.value }))} className="form-input w-full px-3 py-2.5 rounded-xl text-sm" placeholder={placeholder} required />
                  </div>
                ))}
                <button type="submit" disabled={pwLoading} className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm disabled:opacity-50">
                  {pwLoading ? 'A alterar...' : 'Alterar senha'}
                </button>
              </form>
            </div>
          )}

          {/* Tab: Definições (só próprio) */}
          {activeTab === 'settings' && isOwnProfile && (
            <div className="space-y-3">
              <h2 className="font-bold text-gray-800 text-base px-1">Definições</h2>

              {/* Plano e pagamentos — só com a funcionalidade ligada no build e no servidor */}
              {billing.enabled && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                  <button
                    onClick={() => navigate('/planos')}
                    className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 rounded-2xl transition-colors">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center flex-shrink-0">
                      <i className="bi bi-stars text-amber-600 text-lg"></i>
                    </div>
                    <div className="flex-1 text-left">
                      <p className="font-semibold text-gray-800 text-sm">
                        Plano {billing.subscription?.status === 'ACTIVE' ? billing.subscription.plan_name : 'Básico'}
                      </p>
                      <p className="text-xs text-gray-400">
                        {billing.subscription?.status === 'ACTIVE'
                          ? `Activo até ${formatDate(billing.subscription.current_period_end)}`
                          : 'Ver planos, pagamentos e os meus pedidos'}
                      </p>
                    </div>
                    <i className="bi bi-chevron-right text-gray-400 text-sm"></i>
                  </button>
                </div>
              )}

              {/* Informações */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                <button
                  onClick={() => setActiveTab('settings_info')}
                  className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 rounded-2xl transition-colors">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center flex-shrink-0">
                    <i className="bi bi-person text-blue-600 text-lg"></i>
                  </div>
                  <div className="flex-1 text-left">
                    <p className="font-semibold text-gray-800 text-sm">Informações</p>
                    <p className="text-xs text-gray-400">Ver os seus dados de perfil</p>
                  </div>
                  <i className="bi bi-chevron-right text-gray-400 text-sm"></i>
                </button>
              </div>

              {/* Editar perfil */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                <button
                  onClick={() => setActiveTab('settings_edit')}
                  className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 rounded-2xl transition-colors">
                  <div className="w-9 h-9 rounded-xl bg-green-50 flex items-center justify-center flex-shrink-0">
                    <i className="bi bi-pencil text-green-600 text-lg"></i>
                  </div>
                  <div className="flex-1 text-left">
                    <p className="font-semibold text-gray-800 text-sm">Editar perfil</p>
                    <p className="text-xs text-gray-400">Alterar nome e dados pessoais</p>
                  </div>
                  <i className="bi bi-chevron-right text-gray-400 text-sm"></i>
                </button>
              </div>

              {/* Senha */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                <button
                  onClick={() => setActiveTab('settings_password')}
                  className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 rounded-2xl transition-colors">
                  <div className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center flex-shrink-0">
                    <i className="bi bi-lock text-orange-500 text-lg"></i>
                  </div>
                  <div className="flex-1 text-left">
                    <p className="font-semibold text-gray-800 text-sm">Alterar senha</p>
                    <p className="text-xs text-gray-400">Mudar a sua palavra-passe</p>
                  </div>
                  <i className="bi bi-chevron-right text-gray-400 text-sm"></i>
                </button>
              </div>

              {/* Mudar de perfil — só para quem ainda é utilizador normal;
                  irreversível, por isso desaparece assim que houver
                  producerProfile/sellerProfile. */}
              {!producerProfile && !sellerProfile && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100">
                  <button
                    onClick={() => setActiveTab('settings_upgrade')}
                    className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 rounded-2xl transition-colors">
                    <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center flex-shrink-0">
                      <i className="bi bi-arrow-up-circle text-purple-600 text-lg"></i>
                    </div>
                    <div className="flex-1 text-left">
                      <p className="font-semibold text-gray-800 text-sm">Mudar de perfil</p>
                      <p className="text-xs text-gray-400">Tornar-te Produtor ou Vendedor</p>
                    </div>
                    <i className="bi bi-chevron-right text-gray-400 text-sm"></i>
                  </button>
                </div>
              )}

              {/* Tema */}
              <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center">
                      <i className={`bi ${dark ? 'bi-moon-fill text-indigo-500' : 'bi-sun-fill text-yellow-500'} text-lg`}></i>
                    </div>
                    <div>
                      <p className="font-semibold text-gray-800 text-sm">Tema</p>
                      <p className="text-gray-400 text-xs">{dark ? 'Modo escuro activo' : 'Modo claro activo'}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setDark(d => !d)}
                    className={`tap relative w-12 h-6 rounded-full transition-colors duration-300 focus:outline-none ${dark ? 'bg-green-600' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-300 ${dark ? 'translate-x-6' : 'translate-x-0'}`}></span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Sub-tab: Informações */}
          {activeTab === 'settings_info' && isOwnProfile && (() => {
            const cache = getUserCache()
            const contact = profile.contact || profile.telefone || profile.phone || producerProfile?.contact || sellerProfile?.contact || cache.contact || ''
            const districtName = profile.district?.name || profile.distrito?.nome || cache.districtName || ''
            const provinceName = profile.district?.province?.name || cache.provinceName || ''
            const gender = profile.gender || cache.gender || ''
            const farmAddress = producerProfile?.farm_address || cache.farmAddress || ''
            const storeName = sellerProfile?.store_name || cache.storeName || ''
            const storeAddress = sellerProfile?.store_address || cache.storeAddress || ''
            const nuit = sellerProfile?.nuit || cache.nuit || ''
            const sellerTypeRaw = sellerProfile?.seller_type || cache.sellerType || ''
            const sellerTypeLabel = { INDIVIDUAL: 'Individual', COMPANY: 'Empresa', COOPERATIVE: 'Cooperativa' }[sellerTypeRaw] || sellerTypeRaw

            const rows = [
              { label: 'Nome Completo', value: `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || profile.username || '' },
              { label: 'Nome de utilizador', value: profile.username || cache.username || '' },
              { label: 'Email', value: profile.email || cache.email || '' },
              { label: 'Género', value: genderLabel(gender) },
              { label: 'Contacto', value: contact },
              { label: 'Distrito', value: districtName },
              { label: 'Província', value: provinceName },
              { label: 'Tipo de conta', value: roleLabel(cache.role) },
              ...(farmAddress ? [{ label: 'Exploração agrícola', value: farmAddress }] : []),
              ...(storeName    ? [{ label: 'Nome da loja',        value: storeName }]    : []),
              ...(storeAddress ? [{ label: 'Endereço da loja',    value: storeAddress }] : []),
              ...(nuit         ? [{ label: 'NUIT',                value: nuit }]         : []),
              ...(sellerTypeLabel && sellerTypeRaw ? [{ label: 'Tipo de vendedor', value: sellerTypeLabel }] : []),
            ].filter(r => r.value)

            return (
              <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                <div className="flex items-center gap-2 mb-5">
                  <button onClick={() => setActiveTab('settings')} className="text-gray-400 hover:text-gray-600">
                    <i className="bi bi-arrow-left"></i>
                  </button>
                  <h2 className="font-bold text-gray-800">Informações</h2>
                </div>
                <div className="space-y-0">
                  {rows.map(({ label, value }) => (
                    <div key={label} className="flex justify-between items-start py-2.5 border-b border-gray-100 last:border-0 gap-3">
                      <span className="text-gray-500 text-sm flex-shrink-0">{label}</span>
                      <span className="font-medium text-gray-800 text-sm text-right">{value}</span>
                    </div>
                  ))}
                  {rows.length === 0 && (
                    <p className="text-gray-400 text-sm text-center py-4">Sem informações disponíveis</p>
                  )}
                </div>
              </div>
            )
          })()}

          {/* Sub-tab: Mudar de perfil (Bloco B) */}
          {activeTab === 'settings_upgrade' && isOwnProfile && (
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <div className="flex items-center gap-2 mb-5">
                <button
                  onClick={() => (upgradeRoleChoice ? setUpgradeRoleChoice(null) : setActiveTab('settings'))}
                  className="text-gray-400 hover:text-gray-600">
                  <i className="bi bi-arrow-left"></i>
                </button>
                <h2 className="font-bold text-gray-800">Mudar de perfil</h2>
              </div>

              {upgradeReq?.status === 'PENDING' ? (
                <div className="text-center py-6">
                  <div className="w-14 h-14 rounded-full bg-blue-100 flex items-center justify-center mx-auto mb-3">
                    <i className="bi bi-hourglass-split text-blue-600 text-2xl"></i>
                  </div>
                  <h3 className="font-bold text-gray-800 mb-1">Pedido pendente</h3>
                  <p className="text-gray-500 text-sm">Já enviaste um pedido de upgrade. Aguarda a aprovação do administrador.</p>
                </div>
              ) : !upgradeRoleChoice ? (
                <div className="space-y-3">
                  <p className="text-gray-500 text-sm mb-2">Que tipo de conta queres?</p>
                  <button onClick={() => setUpgradeRoleChoice('producer')}
                    className="w-full flex items-center gap-4 p-4 rounded-2xl border-2 bg-green-50 border-green-200 hover:border-green-500 transition-all text-left">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 text-green-700 bg-green-100">
                      <i className="bi bi-tree-fill text-xl"></i>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 text-sm">Produtor</p>
                      <p className="text-gray-500 text-xs leading-relaxed">Publica técnicas agrícolas, vende e compra produtos no mercado.</p>
                    </div>
                    <i className="bi bi-chevron-right text-gray-400 flex-shrink-0"></i>
                  </button>
                  <button onClick={() => setUpgradeRoleChoice('seller')}
                    className="w-full flex items-center gap-4 p-4 rounded-2xl border-2 bg-orange-50 border-orange-200 hover:border-orange-400 transition-all text-left">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 text-orange-600 bg-orange-100">
                      <i className="bi bi-shop-window text-xl"></i>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 text-sm">Vendedor</p>
                      <p className="text-gray-500 text-xs leading-relaxed">Cria uma loja, anuncia produtos e gere as suas vendas.</p>
                    </div>
                    <i className="bi bi-chevron-right text-gray-400 flex-shrink-0"></i>
                  </button>
                </div>
              ) : upgradeRoleChoice === 'producer' ? (
                <form onSubmit={handleUpgradeSubmit} className="space-y-3">
                  {psError && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">{psError}</div>}
                  {editSuccess && <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-xl text-sm">{editSuccess}</div>}
                  <FieldInput label="Contacto" value={upgradeContact} onChange={e => setUpgradeContact(e.target.value)}
                    placeholder="Ex: +258841234567" required icon="bi-telephone" />
                  <FieldInput label="Endereço da exploração agrícola" value={upgradeFarmAddress} onChange={e => setUpgradeFarmAddress(e.target.value)}
                    placeholder="Ex: Bairro, distrito" required icon="bi-geo-alt" />
                  <p className="text-xs text-gray-400 flex items-center gap-1">
                    <i className="bi bi-info-circle"></i> Esta mudança é imediata e definitiva — não é possível voltar a NORMAL depois.
                  </p>
                  <button type="submit" disabled={upgradeLoading}
                    className="w-full btn-primary text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50">
                    {upgradeLoading ? 'A mudar de perfil...' : 'Tornar-me Produtor'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSellerUpgradeSubmit} className="space-y-3">
                  {sellerUpgradeError && <div className="bg-amber-50 border border-amber-200 text-amber-700 px-3 py-2 rounded-xl text-sm">{sellerUpgradeError}</div>}
                  <div>
                    <label className="block text-gray-700 font-medium mb-1.5 text-sm">Tipo de vendedor</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[{ value: 'INDIVIDUAL', label: 'Individual' }, { value: 'COMPANY', label: 'Empresa' }, { value: 'COOPERATIVE', label: 'Cooperativa' }].map(t => (
                        <button key={t.value} type="button"
                          onClick={() => setSellerUpgradeForm(p => ({ ...p, seller_type: t.value }))}
                          className={`py-2 rounded-xl text-xs font-semibold border-2 transition-all ${sellerUpgradeForm.seller_type === t.value ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <FieldInput label="Nome da loja" value={sellerUpgradeForm.store_name} onChange={e => setSellerUpgradeForm(p => ({ ...p, store_name: e.target.value }))}
                    placeholder="Ex: Loja da Maria" required icon="bi-shop" />
                  <FieldInput label={['COMPANY', 'COOPERATIVE'].includes(sellerUpgradeForm.seller_type) ? "NUIT" : "NUIT (opcional)"} value={sellerUpgradeForm.nuit} onChange={e => setSellerUpgradeForm(p => ({ ...p, nuit: e.target.value }))}
                    placeholder="9 dígitos" icon="bi-card-text" />
                  <FieldInput label="Contacto" value={sellerUpgradeForm.contact} onChange={e => setSellerUpgradeForm(p => ({ ...p, contact: e.target.value }))}
                    placeholder="Ex: +258841234567" required icon="bi-telephone" />
                  <FieldInput label="Endereço da loja" value={sellerUpgradeForm.store_address} onChange={e => setSellerUpgradeForm(p => ({ ...p, store_address: e.target.value }))}
                    placeholder="Ex: Bairro, distrito" required icon="bi-geo-alt" />
                  <p className="text-xs text-gray-400 flex items-center gap-1">
                    <i className="bi bi-info-circle"></i> Esta mudança é imediata e definitiva — não é possível voltar a NORMAL depois.
                  </p>
                  <button type="submit" disabled={sellerUpgradeLoading}
                    className="w-full btn-primary text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-50">
                    {sellerUpgradeLoading ? 'A mudar de perfil...' : 'Tornar-me Vendedor'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Sub-tab: Editar */}
          {activeTab === 'settings_edit' && isOwnProfile && (
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <div className="flex items-center gap-2 mb-4">
                <button onClick={() => setActiveTab('settings')} className="text-gray-400 hover:text-gray-600">
                  <i className="bi bi-arrow-left"></i>
                </button>
                <h2 className="font-bold text-gray-800">Editar perfil</h2>
              </div>
              {editError && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl mb-3 text-sm">{editError}</div>}
              {editSuccess && <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-xl mb-3 text-sm">{editSuccess}</div>}
              <form onSubmit={handleEditSubmit} className="space-y-3">
                {/* Foto de perfil */}
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-sm">Foto de perfil</label>
                  <div className="flex items-center gap-3">
                    {editFotoPreview ? (
                      <img src={editFotoPreview} alt="foto" className="w-14 h-14 rounded-full object-cover border-2 border-green-200" />
                    ) : (
                      <div className="w-14 h-14 rounded-full avatar-gradient flex items-center justify-center text-white font-bold text-xl">{initials}</div>
                    )}
                    <label className="flex items-center gap-2 px-3 py-2 border-2 border-dashed border-gray-200 rounded-xl cursor-pointer hover:border-green-400 hover:bg-green-50 transition-all text-sm text-gray-500">
                      <i className="bi bi-camera text-green-600"></i>
                      {editFotoPreview ? 'Trocar foto' : 'Adicionar foto'}
                      <input type="file" accept="image/*" className="hidden"
                        onChange={async e => {
                          const f = e.target.files[0]
                          if (!f) return
                          const compressed = await compressImage(f)
                          setEditForm(p => ({ ...p, foto_perfil: compressed }))
                          const r = new FileReader(); r.onloadend = () => setEditFotoPreview(r.result); r.readAsDataURL(compressed)
                        }} />
                    </label>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-gray-700 font-medium mb-1 text-sm">Primeiro nome</label>
                    <input type="text" value={editForm.first_name}
                      onChange={e => setEditForm(p => ({ ...p, first_name: e.target.value }))}
                      className="form-input w-full px-3 py-2.5 rounded-xl text-sm" />
                  </div>
                  <div>
                    <label className="block text-gray-700 font-medium mb-1 text-sm">Apelido</label>
                    <input type="text" value={editForm.last_name}
                      onChange={e => setEditForm(p => ({ ...p, last_name: e.target.value }))}
                      className="form-input w-full px-3 py-2.5 rounded-xl text-sm" />
                  </div>
                </div>
                {/* Contacto — apenas leitura se vem do registo */}
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-sm">Contacto</label>
                  <div className="relative">
                    <i className="bi bi-telephone absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm"></i>
                    <input type="tel" value={editForm.contact || ''}
                      onChange={e => setEditForm(p => ({ ...p, contact: e.target.value }))}
                      className="form-input w-full pl-9 pr-3 py-2.5 rounded-xl text-sm"
                      placeholder="+258 84 XXX XXXX" />
                  </div>
                </div>
                <button type="submit" disabled={editLoading}
                  className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm disabled:opacity-50">
                  {editLoading ? 'A guardar...' : 'Guardar alterações'}
                </button>
              </form>

              {/* Produtor / Vendedor — edição de dados específicos */}
              {producerProfile && (
                <form onSubmit={handleProducerSubmit} className="mt-4 space-y-3 pt-4 border-t border-gray-100">
                  <p className="text-xs font-bold text-green-700 flex items-center gap-1.5">
                    <i className="bi bi-tree-fill"></i> Dados da Exploração Agrícola
                  </p>
                  <FieldInput label="Contacto" value={producerProfile.contact || ''} onChange={e => setProducerProfile(p => ({ ...p, contact: e.target.value }))} placeholder="+258841234567" icon="bi-telephone" />
                  <FieldInput label="Endereço da exploração" value={producerProfile.farm_address || ''} onChange={e => setProducerProfile(p => ({ ...p, farm_address: e.target.value }))} placeholder="Bairro Central, Manica" icon="bi-geo-alt" />
                  <button type="submit" className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm">Guardar dados do Produtor</button>
                </form>
              )}
              {sellerProfile && (
                <form onSubmit={handleSellerSubmit} className="mt-4 space-y-3 pt-4 border-t border-gray-100">
                  <p className="text-xs font-bold text-blue-700 flex items-center gap-1.5">
                    <i className="bi bi-shop-window"></i> Dados da Loja
                  </p>
                  <FieldInput label="Nome da loja" value={sellerProfile.store_name || ''} onChange={e => setSellerProfile(p => ({ ...p, store_name: e.target.value }))} placeholder="Loja do Carlos" icon="bi-shop" />
                  <FieldInput label="Contacto" value={sellerProfile.contact || ''} onChange={e => setSellerProfile(p => ({ ...p, contact: e.target.value }))} placeholder="+258841234567" icon="bi-telephone" />
                  <FieldInput label="Endereço da loja" value={sellerProfile.store_address || ''} onChange={e => setSellerProfile(p => ({ ...p, store_address: e.target.value }))} placeholder="Av. Eduardo Mondlane" icon="bi-geo-alt" />
                  <FieldInput label="NUIT (opcional)" value={sellerProfile.nuit || ''} onChange={e => setSellerProfile(p => ({ ...p, nuit: e.target.value }))} placeholder="123456789" icon="bi-card-text" />
                  <button type="submit" className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm">Guardar dados da Loja</button>
                </form>
              )}
            </div>
          )}

          {/* Sub-tab: Senha */}
          {activeTab === 'settings_password' && isOwnProfile && (
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
              <div className="flex items-center gap-2 mb-4">
                <button onClick={() => setActiveTab('settings')} className="text-gray-400 hover:text-gray-600">
                  <i className="bi bi-arrow-left"></i>
                </button>
                <h2 className="font-bold text-gray-800">Alterar senha</h2>
              </div>
              {pwError && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl mb-3 text-sm">{pwError}</div>}
              {pwSuccess && <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-xl mb-3 text-sm">{pwSuccess}</div>}
              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                {[
                  { label: 'Senha atual', key: 'old_password', placeholder: '••••••••' },
                  { label: 'Nova senha', key: 'new_password', placeholder: 'Mínimo 8 caracteres' },
                  { label: 'Confirmar nova senha', key: 'confirm', placeholder: 'Repita a nova senha' },
                ].map(({ label, key, placeholder }) => (
                  <div key={key}>
                    <label className="block text-gray-700 font-medium mb-1 text-sm">{label}</label>
                    <input type="password" value={pwForm[key]}
                      onChange={e => setPwForm(p => ({ ...p, [key]: e.target.value }))}
                      className="form-input w-full px-3 py-2.5 rounded-xl text-sm"
                      placeholder={placeholder} required />
                  </div>
                ))}
                <button type="submit" disabled={pwLoading}
                  className="w-full btn-primary text-white py-2.5 rounded-xl font-semibold text-sm disabled:opacity-50">
                  {pwLoading ? 'A alterar...' : 'Alterar senha'}
                </button>
              </form>
            </div>
          )}
            </div>{/* end RIGHT column */}
          </div>{/* end flex gap-6 */}
        </main>
      </div>
      <MobileNav />
    </div>
  )
}

export default Profile
