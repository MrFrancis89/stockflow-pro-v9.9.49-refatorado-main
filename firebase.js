// firebase.js — StockFlow Pro v10.1
// ══════════════════════════════════════════════════════════════════
// v10.1 — HARDENING (gerado pelo auditor StockFlow):
//   [CRÍTICO] Singleton blindado: initFirebase() agora usa getApps()
//             para evitar "Firebase App already exists" em double-init.
//             auth.js e ft-app.js chamam initFirebase() em paralelo —
//             sem o guard, o SDK v10 lança exceção silenciosa.
//   [CRÍTICO] _getDb() exportado para firestoreGateway.js acessar db
//             sem expor a variável privada diretamente.
//   [ALTO]    fbWatch: console.warn substituído por console.error para
//             erros reais do listener. Condição "indisponível antes do
//             login" rebaixada para debug (não é erro).
//   [ALTO]    initFirebase() totalmente idempotente — seguro chamar N
//             vezes de qualquer módulo.
//   [MÉDIO]   Logs estruturados em todas as operações CRUD.
//   [MÉDIO]   _colRef lança mensagens descritivas separando "db null"
//             de "uid null" para facilitar diagnóstico.
//
// v10.0 — Migração para Firebase SDK v10 Modular (tree-shakeable).
// ══════════════════════════════════════════════════════════════════

import { initializeApp, getApps, getApp }
    from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-app.js';
import { getFirestore, collection, doc,
         setDoc, getDocs, deleteDoc, onSnapshot }
    from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js';
import { getAuth, GoogleAuthProvider,
         signInWithPopup, signOut, onAuthStateChanged }
    from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-auth.js';

// ── CONFIGURAÇÃO ──────────────────────────────────────────────────
// Esta versão (firebase.js) é usada SEM Vite, servindo arquivos estáticos
// diretamente. import.meta.env não está disponível nesse modo.
//
// ⚠️  ANTES DE PUBLICAR NO GIT: remova as credenciais abaixo e substitua
//     por placeholders. Use firebase.vite.js (com import.meta.env) em produção.
//     Garanta que .gitignore existe e inclui .env — veja .env.example.
const FIREBASE_CONFIG = {
    apiKey:            'AIzaSyCyEkDlF-9zYG6N-QoibYCCeyyNjr7YQ8I',
    authDomain:        'stockflow-pro-274d7.firebaseapp.com',
    projectId:         'stockflow-pro-274d7',
    storageBucket:     'stockflow-pro-274d7.firebasestorage.app',
    messagingSenderId: '1081617701534',
    appId:             '1:1081617701534:web:d2b8a296ddeaacc961f98f',
};

// ── Estado interno (privado) ──────────────────────────────────────
let _app   = null;
let _db    = null;
let _auth  = null;
let _uid   = null;
let _user  = null;
let _ready = false;
const _readyListeners = [];

// Flag para garantir que initFirebase() é idempotente
let _initCalled = false;

// ── Exports de estado ─────────────────────────────────────────────
export function fbIsAvailable() { return _ready && !!_uid; }
export function fbGetUid()      { return _uid; }
export function fbGetUser()     { return _user; }

/**
 * Retorna a instância do Firestore db.
 * Usado pelo firestoreGateway.js — não expor no restante da app.
 * @returns {import('firebase/firestore').Firestore|null}
 */
export function _getDb() { return _db; }

// ── Singleton Firebase ────────────────────────────────────────────
/**
 * Inicializa o Firebase SDK de forma IDEMPOTENTE.
 * Seguro chamar múltiplas vezes (auth.js + ft-app.js chamam em paralelo).
 * Usa getApps() para evitar "Firebase App already exists" do SDK v10.
 * @returns {Promise<boolean>} true se inicializado com sucesso
 */
export async function initFirebase() {
    // Guard de idempotência — retorna imediatamente se já inicializado
    if (_initCalled && _app && _db && _auth) {
        return true;
    }

    try {
        // SDK v10 modular: getApps() retorna array das apps ativas.
        // Se já existe uma app '[DEFAULT]', reutiliza em vez de recriar.
        _app  = getApps().length === 0
            ? initializeApp(FIREBASE_CONFIG)
            : getApp();

        _db   = getFirestore(_app);
        _auth = getAuth(_app);

        _initCalled = true;
        console.info('[firebase] ✓ SDK inicializado (singleton seguro).');
        return true;
    } catch (e) {
        console.error('[firebase] ✗ Erro ao inicializar SDK:', e);
        return false;
    }
}

// ── Autenticação ──────────────────────────────────────────────────
export function fbGetCurrentUser() {
    return new Promise(resolve => {
        if (!_auth) { resolve(null); return; }
        const unsub = onAuthStateChanged(_auth, user => {
            unsub();
            if (user) { _uid = user.uid; _user = user; _ready = true; }
            resolve(user || null);
        });
    });
}

export async function fbSignInGoogle() {
    if (!_auth) throw new Error('[firebase] Firebase não inicializado.');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
        const cred = await signInWithPopup(_auth, provider);
        _uid   = cred.user.uid;
        _user  = cred.user;
        _ready = true;
        _readyListeners.forEach(fn => fn(_user));
        console.info(`[firebase] ✓ Login Google — UID: ${_uid}`);
        return cred.user;
    } catch (e) {
        console.error('[firebase] ✗ Erro no login Google:', e);
        throw e;
    }
}

export async function fbSignOut() {
    if (!_auth) return;
    try {
        await signOut(_auth);
        _uid   = null;
        _user  = null;
        _ready = false;
        // Reseta flag para permitir reinicialização após logout/login ciclo
        _initCalled = false;
        console.info('[firebase] ✓ Logout realizado.');
    } catch (e) {
        console.error('[firebase] ✗ Erro no logout:', e);
        throw e;
    }
}

export function onFirebaseReady(cb) {
    if (typeof cb === 'function') _readyListeners.push(cb);
}

// ── Referências internas ──────────────────────────────────────────
function _colRef(colecao) {
    if (!_db)  throw new Error(`[firebase] _db é null — initFirebase() não foi chamado ou falhou. (colecao: ${colecao})`);
    if (!_uid) throw new Error(`[firebase] _uid é null — usuário não autenticado. (colecao: ${colecao})`);
    return collection(_db, 'users', _uid, colecao);
}

// ── CRUD ──────────────────────────────────────────────────────────

/**
 * Salva (upsert) um documento.
 * @param {string} colecao
 * @param {string} id
 * @param {object} dados
 */
export async function fbSave(colecao, id, dados) {
    if (!fbIsAvailable()) throw new Error('[firebase] fbSave: usuário não autenticado.');
    try {
        await setDoc(doc(_colRef(colecao), id), dados, { merge: true });
    } catch (e) {
        console.error(`[firebase] ✗ fbSave(${colecao}/${id}):`, e);
        throw e;
    }
}

/**
 * Carrega todos os documentos de uma coleção.
 * @param {string} colecao
 * @returns {Promise<Array<object>>} Array com campo `id` em cada item.
 */
export async function fbLoad(colecao) {
    if (!fbIsAvailable()) throw new Error('[firebase] fbLoad: usuário não autenticado.');
    try {
        const snap = await getDocs(_colRef(colecao));
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
        console.error(`[firebase] ✗ fbLoad(${colecao}):`, e);
        throw e;
    }
}

/**
 * Remove um documento.
 * @param {string} colecao
 * @param {string} id
 */
export async function fbDelete(colecao, id) {
    if (!fbIsAvailable()) throw new Error('[firebase] fbDelete: usuário não autenticado.');
    try {
        await deleteDoc(doc(_colRef(colecao), id));
    } catch (e) {
        console.error(`[firebase] ✗ fbDelete(${colecao}/${id}):`, e);
        throw e;
    }
}

/**
 * Observa mudanças em tempo real em uma coleção.
 *
 * v10.1: console.warn → console.error para erros reais do listener.
 *        Condição "Firebase indisponível" (antes do login) é esperada
 *        e não deve ser logada como aviso — silenciada a nível de debug.
 *
 * @param {string} colecao
 * @param {(dados: Array<object>) => void} callback
 * @returns {() => void} função de cancelamento (unsubscribe)
 */
export function fbWatch(colecao, callback) {
    if (!fbIsAvailable()) {
        // Condição esperada (chamada antes do login) — não é erro real
        // Usar console.debug para não poluir o console em modo produção
        if (location.hostname === 'localhost' || new URLSearchParams(location.search).has('debug')) {
            console.debug(`[firebase] fbWatch(${colecao}): Firebase ainda não disponível — noop.`);
        }
        return () => {};
    }

    try {
        return onSnapshot(
            _colRef(colecao),
            snap => {
                try {
                    callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
                } catch (cbErr) {
                    // Erro no callback do chamador — loga mas não derruba o listener
                    console.error(`[firebase] ✗ fbWatch(${colecao}): erro no callback:`, cbErr);
                }
            },
            e => {
                // Erro REAL do Firestore listener — nunca suprimir como offline
                console.error(`[firebase] ✗ fbWatch(${colecao}): erro do listener Firestore:`, e);
            }
        );
    } catch (e) {
        // Erro ao registrar o listener — também é um erro real
        console.error(`[firebase] ✗ fbWatch(${colecao}): falha ao registrar onSnapshot:`, e);
        return () => {};
    }
}
