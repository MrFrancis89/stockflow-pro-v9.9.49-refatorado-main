// ft-storage.js — StockFlow Pro v10.1
// ══════════════════════════════════════════════════════════════════
// CAMADA DE DADOS — Ficha Técnica
// ──────────────────────────────────────────────────────────────────
// v10.1 — HARDENING (gerado pelo auditor StockFlow):
//   [CRÍTICO] console.warn substituído por console.error em todos os
//             erros reais do Firebase. console.warn era o "falso offline"
//             — mascarava erros de permissão, rede e auth como avisos
//             inócuos sem acionar alertas de monitoramento.
//             console.warn mantido APENAS para QuotaExceededError no LS
//             (condição esperada e não fatal).
//   [ALTO]    safeFirestoreCall aplicado via fbSave/fbLoad/fbDelete
//             (retry + timeout já encapsulados no firebase.js v10.1).
//             A camada ft-storage não precisa envolver novamente — o
//             gateway firebase.js já trata. Mas os catch locais agora
//             logam como ERROR.
//   [MÉDIO]   sincronizarLocalParaFirebase: falhas individuais logadas
//             como error em vez de warn.
//   [MÉDIO]   lsGetAll com proteção extra contra null/undefined.
//
// v10.0 — TAREFA 3: separação clara dados ↔ lógica.
//   • Esta camada é exclusivamente responsável por persistência.
//   • Zero lógica de negócio aqui — apenas CRUD + sincronização.
//   • Estratégia: LocalStorage como fonte primária + Firebase como
//     espelho em nuvem. Fallback automático e transparente.
// ══════════════════════════════════════════════════════════════════

import { fbSave, fbLoad, fbDelete, fbIsAvailable } from './firebase.js';

const LS_PREFIX = 'ft_';
const MOD = 'ft-storage';

// ── LocalStorage helpers ──────────────────────────────────────────
function lsKey(col) { return LS_PREFIX + col; }

function lsGetAll(col) {
    try {
        const raw = localStorage.getItem(lsKey(col));
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        // Proteção: garante que o retorno é sempre um objeto plano
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
            ? parsed
            : {};
    } catch {
        return {};
    }
}

function lsSetAll(col, dados) {
    try {
        localStorage.setItem(lsKey(col), JSON.stringify(dados));
    } catch (e) {
        // QuotaExceededError → condição esperada (LS cheio), não é erro fatal
        // console.warn é correto aqui — não é falso offline, é estado real do dispositivo
        console.warn(`[${MOD}] lsSetAll(${col}): localStorage cheio ou bloqueado.`, e);
    }
}

// ── CRUD principal ────────────────────────────────────────────────

/**
 * Salva (upsert) um item.
 * Escreve no LS imediatamente; tenta espelhar no Firebase em background.
 * @param {string} colecao
 * @param {string} id
 * @param {object} dados
 */
export async function salvar(colecao, id, dados) {
    if (dados === null || dados === undefined) {
        console.error(`[${MOD}] salvar(${colecao}/${id}): dados são null/undefined — abortado.`);
        return;
    }
    const item = { ...dados, id };

    // 1. Persiste local primeiro — garantia de resposta imediata
    const local = lsGetAll(colecao);
    local[id] = item;
    lsSetAll(colecao, local);

    // 2. Espelha no Firebase (não-bloqueante)
    if (fbIsAvailable()) {
        try {
            await fbSave(colecao, id, item);
        } catch (e) {
            // Erro REAL do Firebase — não é "offline esperado"
            console.error(`[${MOD}] fbSave falhou (${colecao}/${id}) — dado salvo no LS mas cloud out-of-sync:`, e);
        }
    }
}

/**
 * Carrega todos os itens de uma coleção.
 * Prioridade: Firebase → LS como fallback automático.
 * @param {string} colecao
 * @returns {Promise<Array>}
 */
export async function carregar(colecao) {
    if (fbIsAvailable()) {
        try {
            const fbDados = await fbLoad(colecao);
            // Atualiza LS com dados do Firebase (keep-in-sync)
            const mapa = {};
            fbDados.forEach(d => { mapa[d.id] = d; });
            lsSetAll(colecao, mapa);
            return fbDados;
        } catch (e) {
            // Erro REAL — pode ser rede, permissão ou auth
            // Usa LS como fallback, mas loga o erro real para rastreabilidade
            console.error(`[${MOD}] fbLoad falhou (${colecao}) — usando LS como fallback:`, e);
        }
    }
    return Object.values(lsGetAll(colecao));
}

/**
 * Remove um item.
 * Remove do LS imediatamente; tenta remover do Firebase em background.
 * @param {string} colecao
 * @param {string} id
 */
export async function remover(colecao, id) {
    const local = lsGetAll(colecao);
    delete local[id];
    lsSetAll(colecao, local);

    if (fbIsAvailable()) {
        try {
            await fbDelete(colecao, id);
        } catch (e) {
            // Erro REAL — item removido do LS mas pode persistir no cloud
            console.error(`[${MOD}] fbDelete falhou (${colecao}/${id}) — removido do LS mas cloud pode ter inconsistência:`, e);
        }
    }
}

// ── Configurações ─────────────────────────────────────────────────
const CFG_KEY = LS_PREFIX + 'config';

/**
 * Salva configurações do usuário.
 * @param {object} dados
 */
export async function salvarConfig(dados) {
    if (!dados || typeof dados !== 'object') {
        console.error(`[${MOD}] salvarConfig: dados inválidos — abortado.`);
        return;
    }
    try {
        localStorage.setItem(CFG_KEY, JSON.stringify(dados));
    } catch (e) {
        // QuotaExceededError — esperado, não fatal
        console.warn(`[${MOD}] salvarConfig LS falhou:`, e);
    }
    if (fbIsAvailable()) {
        try {
            await fbSave('configuracoes', 'default', dados);
        } catch (e) {
            // Erro REAL do Firebase
            console.error(`[${MOD}] salvarConfig Firebase falhou — salvo apenas no LS:`, e);
        }
    }
}

/**
 * Carrega configurações do usuário.
 * @returns {Promise<object|null>}
 */
export async function carregarConfig() {
    if (fbIsAvailable()) {
        try {
            const lista = await fbLoad('configuracoes');
            const cfg = lista.find(d => d.id === 'default');
            if (cfg) return cfg;
        } catch (e) {
            // Erro REAL — cai para LS como fallback
            console.error(`[${MOD}] carregarConfig Firebase falhou — usando LS:`, e);
        }
    }
    try {
        return JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
    } catch (e) {
        // LS corrompido — não fatal, retorna null para usar defaults
        console.error(`[${MOD}] carregarConfig LS corrompido — retornando null:`, e);
        return null;
    }
}

// ── Sincronização ─────────────────────────────────────────────────

/**
 * Push completo LS → Firebase.
 * Chamado após login bem-sucedido ou trigger manual de sync.
 * Inclui todas as coleções gerenciadas pela Ficha Técnica.
 */
export async function sincronizarLocalParaFirebase() {
    if (!fbIsAvailable()) return;

    const colecoes = ['ingredientes', 'receitas', 'preparos', 'gastos'];
    let ok = 0, fail = 0;

    for (const col of colecoes) {
        const local = lsGetAll(col);
        for (const [id, item] of Object.entries(local)) {
            if (!item || typeof item !== 'object') continue; // pula entradas corrompidas
            try {
                await fbSave(col, id, item);
                ok++;
            } catch (e) {
                fail++;
                // Erro REAL de sync — não é "offline esperado"
                console.error(`[${MOD}] sync falhou (${col}/${id}):`, e);
            }
        }
    }
    console.info(`[${MOD}] ✓ Sync concluído: ${ok} ok, ${fail} falhas.`);
}

/**
 * Limpa todos os dados de uma coleção no LS.
 * Usado por funcionalidades de "Limpar tudo" nos módulos.
 * @param {string} colecao
 */
export function limparColecaoLocal(colecao) {
    lsSetAll(colecao, {});
}
