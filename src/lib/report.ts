import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { money, qty } from './format';
import { summarize } from './geometry';
import { STATUS_LABEL, type RoutingResult } from './routing';
import type { Project } from './types';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function reportHtml(project: Project) {
  const { rows, direct, bdi, total } = summarize(project);
  const date = new Date().toLocaleDateString('pt-BR');
  const body = rows
    .filter((r) => r.count > 0)
    .map(
      (r) => `<tr>
        <td><span class="dot" style="background:${r.item.color}"></span>${esc(r.item.name)}</td>
        <td class="n">${qty(r.measured)} ${r.unit}</td>
        <td class="n">${qty(r.item.wastePct)}%</td>
        <td class="n">${qty(r.withWaste)} ${r.unit}</td>
        <td class="n">${money(r.item.unitPrice)}</td>
        <td class="n">${money(r.subtotal)}</td>
      </tr>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Orçamento - ${esc(project.name)}</title>
  <style>
    body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#16202A;padding:32px}
    h1{margin:0 0 4px;font-size:24px} .muted{color:#64748B}
    table{width:100%;border-collapse:collapse;margin-top:24px;font-size:13px}
    th,td{padding:8px;border-bottom:1px solid #E2E8F0;text-align:left}
    th{background:#0F2A43;color:#fff} .n{text-align:right;white-space:nowrap}
    .dot{display:inline-block;width:10px;height:10px;border-radius:5px;margin-right:6px}
    .tot td{font-weight:700;border-bottom:none} .grand td{font-size:16px;color:#F25C05}
  </style></head><body>
  <h1>Orçamento — ${esc(project.name)}</h1>
  <div class="muted">${project.client ? `Cliente: ${esc(project.client)} · ` : ''}${project.address ? `${esc(project.address)} · ` : ''}${date}</div>
  <table>
    <thead><tr><th>Item</th><th class="n">Medido</th><th class="n">Perda</th><th class="n">Quantidade</th><th class="n">Preço unit.</th><th class="n">Subtotal</th></tr></thead>
    <tbody>${body || '<tr><td colspan="6" class="muted">Nenhuma medição ainda.</td></tr>'}</tbody>
    <tfoot>
      <tr class="tot"><td colspan="5" class="n">Custo direto</td><td class="n">${money(direct)}</td></tr>
      <tr class="tot"><td colspan="5" class="n">BDI (${qty(project.bdiPct)}%)</td><td class="n">${money(bdi)}</td></tr>
      <tr class="tot grand"><td colspan="5" class="n">Total</td><td class="n">${money(total)}</td></tr>
    </tfoot>
  </table>
  <p class="muted" style="margin-top:32px;font-size:11px">Gerado pelo TakeOff AI. Quantidades obtidas por medição sobre planta; confira antes de contratar.</p>
  </body></html>`;
}

export async function exportPdf(project: Project) {
  const html = reportHtml(project);
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Compartilhar orçamento' });
}

export function reportCsv(project: Project) {
  const { rows, direct, bdi, total } = summarize(project);
  const f = (n: number) => n.toFixed(2).replace('.', ',');
  const q = (t: string) => `"${t.replace(/"/g, '""')}"`;
  const lines = [
    ['Item', 'Unidade', 'Medido', 'Perda %', 'Quantidade', 'Preço unitário', 'Subtotal'].map(q).join(';'),
    ...rows.map((r) =>
      [q(r.item.name), q(r.unit), f(r.measured), f(r.item.wastePct), f(r.withWaste), f(r.item.unitPrice), f(r.subtotal)].join(';'),
    ),
    ['', '', '', '', '', q('Custo direto'), f(direct)].join(';'),
    ['', '', '', '', '', q(`BDI ${f(project.bdiPct)}%`), f(bdi)].join(';'),
    ['', '', '', '', '', q('Total'), f(total)].join(';'),
  ];
  return '﻿' + lines.join('\n');
}

async function downloadText(name: string, text: string, dialogTitle: string) {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle });
}

const safeName = (t: string) => t.replace(/[^\w-]+/g, '_');

export async function exportCsv(project: Project) {
  await downloadText(`orcamento-${safeName(project.name)}.csv`, reportCsv(project), 'Exportar planilha');
}

/** Cable schedule com as rotas: comprimento estimado e trechos de eletrocalha por cabo, mais a ocupação de cada trecho. */
export function cableCsv(project: Project, result: RoutingResult) {
  const f = (n: number | null | undefined) => (n == null ? '' : n.toFixed(2).replace('.', ','));
  const q = (t: string | undefined) => `"${(t ?? '').replace(/"/g, '""')}"`;
  const sheetName = new Map(project.sheets.map((s) => [s.id, s.name]));
  const lines = [
    [
      'Cabo',
      'De',
      'Para',
      'Tipo',
      'Seção',
      'Planta',
      'Situação',
      'Comprimento estimado (m)',
      'Comprimento no schedule (m)',
      'Rota (trechos)',
    ]
      .map(q)
      .join(';'),
    ...result.routes.map((r) =>
      [
        q(r.cable.tag),
        q(r.cable.from),
        q(r.cable.to),
        q(r.cable.type),
        q(r.cable.size),
        q(r.sheetId ? sheetName.get(r.sheetId) : ''),
        q(STATUS_LABEL[r.status]),
        f(r.lengthM),
        f(r.cable.length),
        q(r.edges.join(' > ')),
      ].join(';'),
    ),
    '',
    ['Trecho', 'Planta', 'Tipo', 'Comprimento (m)', 'Nº de cabos', 'Cabos'].map(q).join(';'),
  ];
  for (const [sheetId, net] of result.networks) {
    const ppm = project.sheets.find((s) => s.id === sheetId)?.pixelsPerMeter;
    for (const e of net.edges)
      lines.push(
        [
          q(e.id),
          q(sheetName.get(sheetId)),
          q(e.kind === 'tray' ? 'Existente' : 'Proposto'),
          f(ppm ? e.len / ppm : null),
          String(e.cables.length),
          q(e.cables.join(', ')),
        ].join(';'),
      );
  }
  return '\uFEFF' + lines.join('\n');
}

export async function exportCableCsv(project: Project, result: RoutingResult) {
  await downloadText(`rotas-${safeName(project.name)}.csv`, cableCsv(project, result), 'Exportar rotas');
}
