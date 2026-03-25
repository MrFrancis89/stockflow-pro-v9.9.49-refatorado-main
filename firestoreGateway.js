// firestoreGateway.js — StockFlow Pro v10.1
// ══════════════════════════════════════════════════════════════════
// GATEWAY ÚNICO DE ACESSO AO FIRESTORE
// ──────────────────────────────────────────────────────────────────
// Toda leitura/escrita no Firestore DEVE passar por aqui.
// Nenhum módulo de UI ou serviço acessa o Firestore diretamente.
//
// Responsabilidades:
//   • Construir referências de coleção/documento com segurança
//   • Aplicar safeFirestoreCall (retry + timeout) em cada operação
//   • Garantir que _db e _uid nunca sejam acessados sem validação
//   • Log estruturado de todas as operações
// ══════════════════════════════════════════════════════════════════

import {
    fbIsAvailable,
    fbGetUid,
    _getDb,          // exportado pelo firebase.js v10.1
} from './firebase.js';

import {
    safeFirestoreCall,
    assertDb,
    sfLog,
} from './firebase-safe.js';

import {
    collection,
    doc,
    setDoc,
    getDocs,
    deleteDoc,
    onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js';

const MOD = 'firestoreGateway';

// ── Helpers internos ──────────────────────────────────────────────

/**
 * Retorna referência de coleção com validação completa.
 * Lança erro descritivo se db ou uid estiverem ausentes.
 * @param {string} colecao
 * @returns {import('firebase/firestore').CollectionReference}
 */
function _colRef(colecao) {
    assertDb(fbIsAvailable(), `_colRef(${colecao})`);
    const db  = _getDb();
    const uid = fbGetUid();
    if (!db)  throw new Error(`[${MOD}] _getDb() retornou null — Firebase não inicializado.`);
    if (!uid) throw new Error(`[${MOD}] fbGetUid() retornou null — usuário não autenticado.`);
    return collection(db, 'users', uid, colecao);
}

/**
 * Retorna referência de documento com validação completa.
 * @param {string} colecao
 * @param {string} id
 * @returns {import('firebase/firestore').DocumentReference}
 */
function _docRef(colecao, id) {
    return doc(_colRef(colecao), id);
}

// ── CRUD ──────────────────────────────────────────────────────────

/**
 * Salva (upsert) um documento no Firestore.
 * @param {string} colecao
 * @param {string} id
 * @param {object} dados
 * @returns {Promise<void>}
 */
export async function gwSave(colecao, id, dados) {
    sfLog.debug(MOD, `gwSave(${colecao}/${id})`);
    await safeFirestoreCall(
        () => setDoc(_docRef(colecao, id), dados, { merge: true }),
        { label: `gwSave(${colecao}/${id})`, tentativas: 3, timeoutMs: 10000 }
    );
    sfLog.info(MOD, `gwSave(${colecao}/${id}) ✓`);
}

/**
 * Carrega todos os documentos de uma coleção.
 * @param {string} colecao
 * @returns {Promise<Array<object>>}
 */
export async function gwLoad(colecao) {
    sfLog.debug(MOD, `gwLoad(${colecao})`);
    const snap = await safeFirestoreCall(
        () => getDocs(_colRef(colecao)),
        { label: `gwLoad(${colecao})`, tentativas: 3, timeoutMs: 10000, fallback: null }
    );
    if (!snap) {
        sfLog.warn(MOD, `gwLoad(${colecao}) retornou null — usando fallback vazio.`);
        return [];
    }
    const result = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    sfLog.debug(MOD, `gwLoad(${colecao}) ✓ — ${result.length} docs`);
    return result;
}

/**
 * Remove um documento.
 * @param {string} colecao
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function gwDelete(colecao, id) {
    sfLog.debug(MOD, `gwDelete(${colecao}/${id})`);
    await safeFirestoreCall(
        () => deleteDoc(_docRef(colecao, id)),
        { label: `gwDelete(${colecao}/${id})`, tentativas: 3, timeoutMs: 8000 }
    );
    sfLog.info(MOD, `gwDelete(${colecao}/${id}) ✓`);
}

/**
 * Observa mudanças em tempo real em uma coleção.
 * @param {string} colecao
 * @param {(dados: Array<object>) => void} callback
 * @returns {() => void} função de cancelamento (unsubscribe)
 */
export function gwWatch(colecao, callback) {
    if (!fbIsAvailable()) {
        // Condição esperada antes do login — não é um erro
        sfLog.debug(MOD, `gwWatch(${colecao}): Firebase indisponível — noop retornado.`);
        return () => {};
    }

    let ref;
    try {
        ref = _colRef(colecao);
    } catch (e) {
        // Erro REAL ao construir referência
        sfLog.error(MOD, `gwWatch(${colecao}): falha ao construir colRef:`, e);
        return () => {};
    }

    try {
        const unsub = onSnapshot(
            ref,
            snap => {
                try {
                    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
                } catch (cbErr) {
                    sfLog.error(MOD, `gwWatch(${colecao}): erro no callback:`, cbErr);
                }
            },
            e => {
                // Erro REAL do listener — nunca suprimir
                sfLog.error(MOD, `gwWatch(${colecao}): erro do listener Firestore:`, e);
            }
        );
        sfLog.debug(MOD, `gwWatch(${colecao}) listener ativo.`);
        return unsub;
    } catch (e) {
        sfLog.error(MOD, `gwWatch(${colecao}): falha ao registrar onSnapshot:`, e);
        return () => {};
    }
}

/**
 * Verifica se o gateway está operacional.
 * Útil para diagnóstico em boot.
 * @returns {boolean}
 */
export function gwIsReady() {
    return fbIsAvailable();
}
