// ft-firebase.js — StockFlow Pro v10.1
// ══════════════════════════════════════════════════════════════════
// Re-exporta tudo do módulo Firebase unificado.
// A Ficha Técnica usa este alias para compatibilidade com imports existentes.
//
// v10.1 — Nenhuma alteração de API. Alias mantido para não quebrar
//         os imports em ft-app.js, ft-ingredientes.js, ft-receitas.js,
//         ft-gastos.js, ft-preparo.js, ft-negocio.js, ft-tamanhos.js,
//         ft-exportacao.js e outros módulos da Ficha Técnica.
//         Todas as correções de hardening estão em firebase.js.
// ══════════════════════════════════════════════════════════════════
export * from './firebase.js';
