import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { money, qty } from './format';
import { summarize } from './geometry';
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

export async function exportCsv(project: Project) {
  const csv = reportCsv(project);
  const name = `orcamento-${project.name.replace(/[^\w-]+/g, '_')}.csv`;
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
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
  file.write(csv);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Exportar planilha' });
}
