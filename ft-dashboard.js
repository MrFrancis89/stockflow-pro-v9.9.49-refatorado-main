// ft-dashboard.js — StockFlow Pro V2.1
// ══════════════════════════════════════════════════════════════════
// V2.1 — HARDENING (gerado pelo auditor StockFlow):
//   [ALTO]    r.custo_total e r.preco_venda acessados sem verificação
//             de tipo. Se Firestore retorna undefined (campo ausente),
//             operações aritméticas geravam NaN que propagava para toda
//             a UI. Todos os acessos agora têm proteção isFinite().
//   [ALTO]    r.ingredientes?.some() — encadeamento opcional adicionado
//             para evitar TypeError se ingredientes for null/undefined.
//   [MÉDIO]   calcRendimento chamado com args potencialmente NaN —
//             proteção adicionada antes da chamada.
//   [MÉDIO]   ings.filter no bloco de rendimento: ingrediente_id
//             comparado sem verificar se i e i.ingrediente_id existem.
//   [LEVE]    Logs estruturados adicionados no renderDashboard.
//
// V2: Integração com ft-ia.js para painel de Análise Inteligente.
// ══════════════════════════════════════════════════════════════════
import { getReceitasAtivas } from './ft-receitas.js';
import { getIngredientes } from './ft-ingredientes.js';
import { calcPrecoMarkup, calcLucro, calcMargemReal, calcRendimento } from './ft-calc.js';
import { formatCurrency, formatPercent, formatQtdUnid, formatNum, esc } from './ft-format.js';
import { renderEmpty, renderTutorial, animateSection } from './ft-ui.js';
import { ico } from './ft-icons.js';
import { renderInsightsPanel } from './ft-ia.js';

const MOD = 'ft-dashboard';

// ── Helpers de acesso seguro ──────────────────────────────────────
/**
 * Retorna número seguro a partir de um valor potencialmente undefined/null/NaN.
 * Evita propagação de NaN em toda a aritmética do dashboard.
 */
function _safeNum(v, fallback = 0) {
    const n = Number(v);
    return (isFinite(n) && !isNaN(n)) ? n : fallback;
}

// ── renderDashboard ───────────────────────────────────────────────
export function renderDashboard() {
    const recs = getReceitasAtivas();
    const ings = getIngredientes();
    const wrap = document.getElementById('ft-dashboard');
    if (!wrap) return;

    renderTutorial('ft-sec-dash', 'dash', ico.dashboard, 'Entendendo o Dashboard', [
        'O dashboard usa <strong>markup 200%</strong> como referência para comparações.',
        'KPIs mostram um panorama rápido do seu cardápio.',
        'O ranking lista as pizzas da mais lucrativa para a menos lucrativa.',
        'Receitas com <strong>margem negativa</strong> são sinalizadas para correção.',
        '<strong>V2:</strong> O painel de IA detecta problemas automaticamente.',
    ]);

    if (!recs.length) {
        renderEmpty(wrap, ico.dashboard,
            'Dashboard vazio',
            'Cadastre receitas para ver as estatísticas de lucratividade.');
        return;
    }

    const MK = 200;

    // v2.1: _safeNum em todos os campos numéricos vindos do Firestore/LS
    const custos = recs.map(r => _safeNum(r.custo_total));
    const precos = custos.map(c => calcPrecoMarkup(c, MK));
    const lucros = precos.map((p, i) => calcLucro(p, custos[i]));
    const margs  = precos.map((p, i) => calcMargemReal(p, custos[i]));
    const n      = recs.length;

    const custoMed = custos.reduce((a, b) => a + b, 0) / n;
    const margMed  = margs.reduce((a, b) => a + b, 0) / n;

    // V2: média do preço de venda real (preco_venda definido pelo usuário)
    // v2.1: _safeNum em preco_venda — campo ausente no Firestore vira 0, não NaN
    const comPreco      = recs.filter(r => _safeNum(r.preco_venda) > 0);
    const precoMedVenda = comPreco.length
        ? comPreco.reduce((s, r) => s + _safeNum(r.preco_venda), 0) / comPreco.length
        : 0;

    // índices de destaques — safe mesmo com custos zerados
    const iMC = custos.reduce((mi, v, i, a) => v > a[mi] ? i : mi, 0);
    const imc = custos.reduce((mi, v, i, a) => v < a[mi] ? i : mi, 0);
    const iML = lucros.reduce((mi, v, i, a) => v > a[mi] ? i : mi, 0);

    const ranking = recs
        .map((r, i) => ({ r, c: custos[i], p: precos[i], l: lucros[i], m: margs[i] }))
        .sort((a, b) => b.l - a.l);

    const negativas = ranking.filter(it => it.m <= 0 || it.c === 0);
    _atualizarBadgeAlerta(negativas.length);

    const alertaHtml = negativas.length ? `
        <div class="ft-alerta-margem">
            <div class="ft-alerta-ico">${ico.warn}</div>
            <div class="ft-alerta-body">
                <div class="ft-alerta-titulo">Atenção: margem negativa</div>
                <div class="ft-alerta-sub">
                    ${negativas.map(it =>
                        `<span class="ft-alerta-nome">${esc(it.r.nome || '')}</span>`
                    ).join('')}
                </div>
                <div class="ft-alerta-hint">Verifique os custos no Simulador.</div>
            </div>
        </div>` : '';

    wrap.innerHTML = `
        ${alertaHtml}

        <div class="ft-kpis">
            <div class="ft-kpi">
                <div class="ft-kpi-ico">${ico.recipes}</div>
                <div class="ft-kpi-val">${n}</div>
                <div class="ft-kpi-lbl">Receitas</div>
            </div>
            <div class="ft-kpi">
                <div class="ft-kpi-ico">${ico.ingredients}</div>
                <div class="ft-kpi-val">${Array.isArray(ings) ? ings.length : 0}</div>
                <div class="ft-kpi-lbl">Ingredientes</div>
            </div>
            <div class="ft-kpi">
                <div class="ft-kpi-ico">${ico.tag}</div>
                <div class="ft-kpi-val">${formatCurrency(custoMed)}</div>
                <div class="ft-kpi-lbl">Custo médio</div>
            </div>
            ${precoMedVenda > 0 ? `
            <div class="ft-kpi ft-kpi-hi">
                <div class="ft-kpi-ico">${ico.money}</div>
                <div class="ft-kpi-val">${formatCurrency(precoMedVenda)}</div>
                <div class="ft-kpi-lbl">Preço médio venda</div>
            </div>` : `
            <div class="ft-kpi${margMed < 0 ? ' ft-kpi-danger' : ' ft-kpi-hi'}">
                <div class="ft-kpi-ico">${ico.money}</div>
                <div class="ft-kpi-val">${formatPercent(margMed)}</div>
                <div class="ft-kpi-lbl">Margem média</div>
            </div>`}
        </div>

        <div id="ft-ia-insights-container"></div>

        <div class="ft-dash-sec-title section-enter">Destaques</div>
        <div class="ft-destaques">
            <div class="ft-dest ft-dest-green">
                <div class="ft-dest-ico">${ico.trophy}</div>
                <div>
                    <div class="ft-dest-lbl">Mais lucrativa</div>
                    <div class="ft-dest-name">${esc(recs[iML]?.nome || '')}</div>
                    <div class="ft-dest-val">${formatCurrency(lucros[iML])} lucro</div>
                </div>
            </div>
            ${n > 1 ? `
            <div class="ft-dest ft-dest-amber">
                <div class="ft-dest-ico">${ico.star}</div>
                <div>
                    <div class="ft-dest-lbl">Mais cara (custo)</div>
                    <div class="ft-dest-name">${esc(recs[iMC]?.nome || '')}</div>
                    <div class="ft-dest-val">${formatCurrency(custos[iMC])} custo</div>
                </div>
            </div>
            <div class="ft-dest ft-dest-blue">
                <div class="ft-dest-ico">${ico.check}</div>
                <div>
                    <div class="ft-dest-lbl">Mais barata (custo)</div>
                    <div class="ft-dest-name">${esc(recs[imc]?.nome || '')}</div>
                    <div class="ft-dest-val">${formatCurrency(custos[imc])} custo</div>
                </div>
            </div>` : ''}
        </div>

        <div class="ft-dash-sec-title">
            Ranking <span class="ft-dash-sec-sub">markup ${MK}%</span>
        </div>
        <div class="ft-ranking">
            ${ranking.map((it, pos) => {
                const barW  = ranking[0].l > 0 ? (it.l / ranking[0].l * 100).toFixed(1) : 0;
                const medal = pos === 0 ? '1.' : pos === 1 ? '2.' : pos === 2 ? '3.' : '';
                const negCls = it.m <= 0 ? 'ft-rank-item-neg' : '';
                return `
                <div class="ft-rank-item ${negCls}">
                    <div class="ft-rank-pos">${medal || pos + 1}</div>
                    <div class="ft-rank-body">
                        <div class="ft-rank-name">
                            ${esc(it.r.nome || '')}
                            <span class="ft-tam-pill">${it.r.tamanho || ''}</span>
                            ${it.m <= 0 ? `<span class="ft-warn-badge">${ico.warn}</span>` : ''}
                        </div>
                        <div class="ft-rank-sub">Custo ${formatCurrency(it.c)} · Preço ${formatCurrency(it.p)}</div>
                        <div class="ft-rank-bar-wrap">
                            <div class="ft-rank-bar${it.m <= 0 ? ' red' : ''}" style="width:${barW}%"></div>
                        </div>
                    </div>
                    <div class="ft-rank-right">
                        <div class="ft-rank-lucro${it.l <= 0 ? ' neg' : ''}">${formatCurrency(it.l)}</div>
                        <div class="ft-rank-marg">${formatPercent(it.m)}</div>
                    </div>
                </div>`;
            }).join('')}
        </div>

        ${_renderRendimento(recs, ings)}`;

    // V2: painel IA renderizado após DOM montado
    const receitasParaIA = recs.map(r => ({
        nome:        r.nome        || '',
        custo_total: _safeNum(r.custo_total),
        preco_venda: _safeNum(r.preco_venda),
    }));
    try {
        renderInsightsPanel('ft-ia-insights-container', receitasParaIA, { margem_alvo: 30 });
    } catch (e) {
        // Falha no painel IA não deve derrubar o dashboard inteiro
        console.error(`[${MOD}] renderInsightsPanel falhou:`, e);
    }
}

// ── Bloco de rendimento de ingredientes ──────────────────────────
/**
 * v2.1: extraído para função separada com proteções null/undefined
 *       em ingrediente_id, quantidade_embalagem e unidade.
 */
function _renderRendimento(recs, ings) {
    if (!Array.isArray(ings) || !ings.length) return '';

    // v2.1: proteção ?.some com verificação de i e i.ingrediente_id
    const ingsUsados = ings.filter(ig =>
        ig && ig.id &&
        recs.some(r => Array.isArray(r.ingredientes) &&
            r.ingredientes.some(i => i && i.ingrediente_id === ig.id)
        )
    );

    if (!ingsUsados.length) return '';

    return `
        <div class="ft-dash-sec-title">Rendimento de ingredientes</div>
        <div class="ft-rendilist">
            ${ingsUsados
                .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
                .map(ig => {
                    const usos = recs.flatMap(r =>
                        (Array.isArray(r.ingredientes) ? r.ingredientes : [])
                            .filter(i => i && i.ingrediente_id === ig.id)
                            .map(i => ({ pizza: r.nome || '', qtd: _safeNum(i.quantidade) }))
                    );

                    // v2.1: proteção em quantidade_embalagem e unidade
                    const embQtd = _safeNum(ig.quantidade_embalagem);

                    return `
                    <div class="ft-rend-card">
                        <div class="ft-rend-hd">
                            <span class="ft-rend-nome">${esc(ig.nome || '')}</span>
                            <span class="ft-rend-emb">${formatQtdUnid(embQtd, ig.unidade || '')}/emb.</span>
                        </div>
                        ${usos.map(u => {
                            // v2.1: proteção em calcRendimento — evita divisão por zero
                            const rend = embQtd > 0 && u.qtd > 0
                                ? calcRendimento(embQtd, u.qtd)
                                : 0;
                            return `
                            <div class="ft-rend-row">
                                <span>${esc(u.pizza)}</span>
                                <span class="ft-rend-qtd">${formatQtdUnid(u.qtd, ig.unidade || '')}/pizza</span>
                                <span class="ft-rend-res">${formatNum(rend, 1)} pizzas/emb.</span>
                            </div>`;
                        }).join('')}
                    </div>`;
                }).join('')}
        </div>`;
}

// ── Badge de alerta ───────────────────────────────────────────────
function _atualizarBadgeAlerta(n) {
    const btn = document.querySelector('.ft-nav-btn[data-tab="dash"]');
    if (!btn) return;
    let badge = btn.querySelector('.ft-nav-badge');
    if (n > 0) {
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'ft-nav-badge';
            btn.appendChild(badge);
        }
        badge.textContent = n;
    } else {
        badge?.remove();
    }
}
