// firebase-safe.js — StockFlow Pro v10.1
// ══════════════════════════════════════════════════════════════════
// CAMADA DE SEGURANÇA — Wrappers, retry, timeout e logging profissional
// ──────────────────────────────────────────────────────────────────
// Novidades v10.1:
//   • safeFirestoreCall  — wrapper universal com retry + timeout
//   • assertDb           — lança erro descritivo se db/uid ausente
//   • withRetry          — retry exponencial genérico
//   • withTimeout        — race contra Promise.reject após N ms
//   • sfLog              — logging estruturado (nunca polui UI)
//   • isSafari / isIOS   — detecção para fallbacks leves
// ══════════════════════════════════════════════════════════════════

// ── Detecção de plataforma ────────────────────────────────────────
export const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

// ── Logging estruturado ───────────────────────────────────────────
// Nunca exibe alertas ou modais — apenas registra no console com nível correto.
const LOG_PREFIX = '[StockFlow]';

export const sfLog = {
    info:  (modulo, msg, ...extra) =>
        console.info(`${LOG_PREFIX} [${modulo}] ✓ ${msg}`, ...extra),
    warn:  (modulo, msg, ...extra) =>
        console.warn(`${LOG_PREFIX} [${modulo}] ⚠ ${msg}`, ...extra),
    error: (modulo, msg, ...extra) =>
        console.error(`${LOG_PREFIX} [${modulo}] ✗ ${msg}`, ...extra),
    debug: (modulo, msg, ...extra) => {
        // Só exibe em modo dev (localhost ou ?debug=1)
        if (location.hostname === 'localhost' || new URLSearchParams(location.search).has('debug')) {
            console.debug(`${LOG_PREFIX} [${modulo}] ⟳ ${msg}`, ...extra);
        }
    },
};

// ── Timeout ───────────────────────────────────────────────────────
/**
 * Aplica um timeout a qualquer Promise.
 * @param {Promise<T>} promise
 * @param {number} ms — milissegundos até rejeitar
 * @param {string} [label] — nome da operação para o erro
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms = 10000, label = 'operação') {
    let timerId;
    const timeout = new Promise((_, reject) => {
        timerId = setTimeout(
            () => reject(new Error(`[firebase-safe] Timeout em "${label}" após ${ms}ms`)),
            ms
        );
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timerId));
}

// ── Retry exponencial ─────────────────────────────────────────────
/**
 * Executa fn() com retry exponencial em caso de falha.
 * @param {() => Promise<T>} fn
 * @param {object} [opts]
 * @param {number} [opts.tentativas=3]
 * @param {number} [opts.baseDelayMs=500]
 * @param {string} [opts.label='']
 * @returns {Promise<T>}
 */
export async function withRetry(fn, { tentativas = 3, baseDelayMs = 500, label = '' } = {}) {
    let ultimoErro;
    for (let i = 0; i < tentativas; i++) {
        try {
            return await fn();
        } catch (e) {
            ultimoErro = e;
            // Não retenta erros de permissão ou autenticação
            if (e?.code === 'permission-denied' || e?.code === 'unauthenticated') throw e;
            if (i < tentativas - 1) {
                const delay = baseDelayMs * Math.pow(2, i); // 500ms, 1000ms, 2000ms
                sfLog.warn('firebase-safe', `${label} falhou (tentativa ${i + 1}/${tentativas}) — retry em ${delay}ms`, e?.message);
                await new Promise(r => setTimeout(r, delay));
            }
        }
    }
    throw ultimoErro;
}

// ── assertDb ──────────────────────────────────────────────────────
/**
 * Lança erro descritivo se Firebase não estiver pronto.
 * @param {boolean} disponivel — resultado de fbIsAvailable()
 * @param {string} contexto — nome da operação chamadora
 */
export function assertDb(disponivel, contexto = 'operação') {
    if (!disponivel) {
        throw new Error(
            `[firebase-safe] assertDb falhou em "${contexto}": ` +
            `Firebase não inicializado ou usuário não autenticado.`
        );
    }
}

// ── safeFirestoreCall ─────────────────────────────────────────────
/**
 * Wrapper universal: executa uma chamada Firestore com retry + timeout.
 * Registra erros reais no console sem suprimir ou mascarar como "offline".
 *
 * @param {() => Promise<T>} fn       — chamada Firestore a executar
 * @param {object} [opts]
 * @param {string} [opts.label]       — nome da operação (ex: 'fbSave receitas/abc')
 * @param {number} [opts.tentativas]  — número de tentativas (padrão: 3)
 * @param {number} [opts.timeoutMs]   — timeout por tentativa em ms (padrão: 10000)
 * @param {T}      [opts.fallback]    — valor retornado em caso de falha definitiva
 * @returns {Promise<T>}
 */
export async function safeFirestoreCall(fn, {
    label      = 'Firestore',
    tentativas = 3,
    timeoutMs  = 10000,
    fallback   = undefined,
} = {}) {
    try {
        return await withRetry(
            () => withTimeout(fn(), timeoutMs, label),
            { tentativas, label }
        );
    } catch (e) {
        // Erro REAL — nunca mascarar como "sem conexão"
        sfLog.error('firebase-safe', `${label} falhou definitivamente:`, e);

        // Fallback leve para iOS/Safari (evita tela branca)
        if (fallback !== undefined) {
            sfLog.warn('firebase-safe', `${label} — retornando fallback:`, fallback);
            return fallback;
        }
        throw e;
    }
}

// ── Verificação de conectividade real ─────────────────────────────
/**
 * Retorna true se o navegador reporta online.
 * NÃO deve ser usado para suprimir erros Firestore —
 * serve apenas para UI informativa (banner offline).
 */
export function isOnline() {
    return navigator.onLine !== false;
}
