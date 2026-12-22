# CI (GitHub Actions) — por ativar

`frontend-ci.yml` corre em cada push e PR: testes (vitest) e build.

Para ativar, o dono do repositório move o ficheiro para
`.github/workflows/frontend-ci.yml` (no GitHub: abrir o ficheiro → editar →
mudar o caminho no nome → commit). Ficou aqui porque gravar ficheiros em
`.github/workflows/` exige uma permissão extra do GitHub.
