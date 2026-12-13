import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { canImportCableFiles, pickEquipmentPdf, pickScheduleFile } from '../lib/cableImport';
import { PALETTE, parseNum, qty, uid } from '../lib/format';
import { saveImage } from '../lib/imageStore';
import { exportCableCsv } from '../lib/report';
import { routeProject, tagList } from '../lib/routing';
import { FIELD_LABEL, detectSchedule, normTag, scheduleToCables, type ColumnMap, type Field, type Schedule } from '../lib/schedule';
import type { Equipment, Measurement, Project, Sheet } from '../lib/types';
import { Button, C, Card, Chip, confirm, notify, s } from './ui';

type Props = { project: Project; update: (fn: (p: Project) => Project) => void };

export function CablesTab({ project, update }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Schedule | null>(null);
  const cables = project.cables ?? [];
  const tags = useMemo(() => tagList(project), [project]);
  const result = useMemo(() => routeProject(project), [project]);
  const located = tags.filter((t) => t.located);
  const missing = tags.filter((t) => !t.located);
  const ok = result.routes.filter((r) => r.status === 'ok');
  const totalCable = ok.reduce((sum, r) => sum + (r.lengthM ?? 0), 0);
  const uncalibrated = ok.filter((r) => r.lengthM == null).length;
  const trayM = [...result.networks].reduce((sum, [sheetId, net]) => {
    const ppm = project.sheets.find((x) => x.id === sheetId)?.pixelsPerMeter;
    return sum + (ppm ? net.edges.filter((e) => e.cables.length).reduce((a, e) => a + e.len / ppm, 0) : 0);
  }, 0);

  const importSchedule = async () => {
    try {
      setBusy('Lendo o cable schedule…');
      const grids = await pickScheduleFile();
      if (!grids) return;
      const schedule = detectSchedule(grids);
      if (!schedule || !schedule.rows.length) return notify('Cable schedule', 'Não encontrei linhas de dados no arquivo.');
      setPending(schedule);
    } catch (e) {
      notify('Não foi possível ler o arquivo', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const applySchedule = async (schedule: Schedule) => {
    const list = scheduleToCables(schedule);
    if (!list.length) return notify('Cable schedule', 'Nenhuma linha tem origem e destino preenchidos com essas colunas.');
    if (cables.length && !(await confirm('Substituir o cable schedule?', `Os ${cables.length} cabos atuais serão trocados.`, 'Substituir')))
      return;
    setPending(null);
    update((p) => ({ ...p, cables: list }));
    notify('Cable schedule importado', `${list.length} cabo(s) lidos.`);
  };

  const importEquipment = async () => {
    try {
      setBusy('Lendo o PDF…');
      const wanted = tags.map((t) => t.tag);
      const pages = await pickEquipmentPdf(wanted, setBusy);
      if (!pages.length) return;
      setBusy('Salvando plantas…');
      const sheets: Sheet[] = [];
      const found: Equipment[] = [];
      for (const page of pages) {
        const id = uid();
        const imageRef = await saveImage(id, page.image.base64);
        sheets.push({ id, name: page.image.name, imageRef, width: page.image.width, height: page.image.height });
        for (const f of page.found) found.push({ id: uid(), tag: f.tag, sheetId: id, pos: f.pos, source: 'pdf' });
      }
      update((p) => {
        const equipment = [...(p.equipment ?? [])];
        for (const f of found) {
          const i = equipment.findIndex((e) => normTag(e.tag) === normTag(f.tag));
          if (i >= 0) equipment[i] = { ...equipment[i], sheetId: f.sheetId, pos: f.pos, source: 'pdf' };
          else equipment.push(f);
        }
        return { ...p, sheets: [...p.sheets, ...sheets], equipment };
      });
      const unique = new Set(found.map((f) => normTag(f.tag))).size;
      notify(
        'Equipamentos',
        unique
          ? `${unique} equipamento(s) localizados em ${pages.length} página(s).`
          : 'Nenhum TAG encontrado no texto do PDF (pode ser um PDF escaneado). As páginas foram importadas: localize os equipamentos com a IA ou manualmente na tela de rotas.',
      );
    } catch (e) {
      notify('Não foi possível ler o PDF', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const sendTraysToBudget = () => {
    const loaded = [...result.networks].flatMap(([sheetId, net]) =>
      net.edges.filter((e) => e.cables.length).map((e) => ({ sheetId, points: [net.nodes[e.a], net.nodes[e.b]], label: e.id })),
    );
    if (!loaded.length) return notify('Nenhuma rota calculada ainda.');
    update((p) => {
      const items = [...p.items];
      let item = items.find((i) => i.name === TRAY_ITEM && i.type === 'linear');
      if (!item) {
        item = { id: uid(), name: TRAY_ITEM, type: 'linear', color: PALETTE[items.length % PALETTE.length], unitPrice: 0, wastePct: 5 };
        items.push(item);
      }
      const itemId = item.id;
      const ms: Measurement[] = loaded.map((l) => ({ id: uid(), itemId, type: 'linear', source: 'ai', ...l }));
      return { ...p, items, measurements: [...p.measurements.filter((m) => m.itemId !== itemId), ...ms] };
    });
    notify('Orçamento', `${loaded.length} trecho(s) lançados no item "${TRAY_ITEM}".`);
  };

  return (
    <View style={{ gap: 16 }}>
      {!canImportCableFiles ? (
        <Card style={{ borderColor: '#F59E0B', backgroundColor: '#FFFBEB' }}>
          <Text style={{ color: '#92400E' }}>
            A leitura de Excel e PDF está disponível na versão web. No celular você ainda pode ver e ajustar as rotas.
          </Text>
        </Card>
      ) : null}

      {Platform.OS === 'web' && !cables.length ? (
        <Card style={{ backgroundColor: '#F0F9FF', borderColor: '#BAE6FD' }}>
          <Text style={{ color: C.text, fontWeight: '700', marginBottom: 6 }}>Quer testar? Baixe os arquivos de exemplo:</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {EXAMPLES.map(([file, label]) => (
              <Button
                key={file}
                title={label}
                small
                variant="ghost"
                onPress={() => window.open(`${BASE_URL}/exemplos/${file}`, '_blank')}
              />
            ))}
          </View>
        </Card>
      ) : null}

      <Card>
        <Text style={s.h2}>1. Cable schedule</Text>
        <Text style={[s.muted, { marginTop: 4, marginBottom: 12, lineHeight: 20 }]}>
          Excel (.xlsx/.xls), CSV ou PDF. As colunas de TAG, origem (From/De), destino (To/Para), tipo, seção e comprimento são reconhecidas
          automaticamente e você pode corrigir.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Button title="Importar schedule" icon="📊" small onPress={importSchedule} disabled={!!busy || !canImportCableFiles} />
          {cables.length ? (
            <Button
              title="Limpar"
              small
              variant="ghost"
              onPress={async () => {
                if (await confirm('Apagar o cable schedule?')) update((p) => ({ ...p, cables: [] }));
              }}
            />
          ) : null}
          <Text style={{ fontWeight: '800', color: C.text }}>{cables.length} cabo(s)</Text>
        </View>
        {cables.slice(0, 6).map((c) => (
          <Text key={c.id} style={[s.muted, { marginTop: 6 }]} numberOfLines={1}>
            <Text style={{ fontWeight: '700', color: C.text }}>{c.tag}</Text> {c.from} → {c.to}
            {c.type || c.size ? ` · ${[c.type, c.size].filter(Boolean).join(' ')}` : ''}
          </Text>
        ))}
        {cables.length > 6 ? <Text style={[s.muted, { marginTop: 6 }]}>… e mais {cables.length - 6}</Text> : null}
      </Card>

      <Card>
        <Text style={s.h2}>2. Equipamentos na planta (PDF)</Text>
        <Text style={[s.muted, { marginTop: 4, marginBottom: 12, lineHeight: 20 }]}>
          Importe o PDF do layout. Os TAGs do cable schedule são procurados no texto do PDF e cada página com equipamentos vira uma planta.
          Importe o schedule antes, para o app saber quais TAGs procurar. PDF escaneado: use “✦ Localizar com IA” na tela de rotas.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Button title="Ler equipamentos do PDF" icon="📄" small onPress={importEquipment} disabled={!!busy || !canImportCableFiles} />
          <Text style={{ fontWeight: '800', color: C.text }}>
            {located.length} de {tags.length} localizados
          </Text>
        </View>
        {missing.length ? (
          <Text style={[s.muted, { marginTop: 10 }]} numberOfLines={3}>
            Não localizados: {missing.map((t) => t.tag).join(', ')}
          </Text>
        ) : null}
      </Card>

      <Card>
        <Text style={s.h2}>3. Rotas de eletrocalha</Text>
        <Text style={[s.muted, { marginTop: 4, marginBottom: 12, lineHeight: 20 }]}>
          Os cabos seguem eletrocalhas ortogonais. Se a planta já tiver eletrocalhas (desenhadas por você ou detectadas pela IA), elas são
          usadas; onde não houver, o app propõe um tronco principal com derivações até cada equipamento.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 12 }}>
          <Stat label="Cabos roteados" value={`${ok.length} / ${cables.length}`} />
          <Stat label="Cabo estimado" value={`${qty(totalCable)} m`} />
          <Stat label="Eletrocalha usada" value={`${qty(trayM)} m`} />
        </View>
        {uncalibrated ? (
          <Text style={{ color: '#92400E', marginBottom: 12 }}>
            {uncalibrated} rota(s) em plantas sem escala: calibre a escala na tela de medição para ter comprimentos em metros.
          </Text>
        ) : null}
        <RoutingSettingsFields project={project} update={update} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <Button
            title="Abrir rotas na planta"
            icon="🧭"
            small
            disabled={!project.sheets.length}
            onPress={() => router.push(`/routing/${project.id}`)}
          />
          <Button
            title="Exportar rotas (CSV)"
            icon="⬇"
            small
            variant="secondary"
            disabled={!cables.length}
            onPress={() => exportCableCsv(project, result).catch((e) => notify('Erro ao exportar', (e as Error).message))}
          />
          <Button title="Lançar eletrocalhas no orçamento" small variant="ghost" disabled={!ok.length} onPress={sendTraysToBudget} />
        </View>
      </Card>

      {busy ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center' }}>
          <ActivityIndicator color={C.primary} />
          <Text style={s.muted}>{busy}</Text>
        </View>
      ) : null}

      {pending ? <ColumnMapper schedule={pending} onCancel={() => setPending(null)} onConfirm={applySchedule} /> : null}
    </View>
  );
}

const TRAY_ITEM = 'Eletrocalha (rotas de cabos)';
const BASE_URL = (Constants.expoConfig?.experiments?.baseUrl ?? '').replace(/\/$/, '');
const EXAMPLES = [
  ['cable-schedule.xlsx', 'Cable schedule (Excel)'],
  ['cable-schedule.pdf', 'Cable schedule (PDF)'],
  ['planta-equipamentos.pdf', 'Planta de equipamentos (PDF)'],
] as const;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{value}</Text>
    </View>
  );
}

function RoutingSettingsFields({ project, update }: Props) {
  const r = project.routing ?? { slackPct: 10, dropM: 2 };
  const [slack, setSlack] = useState(String(r.slackPct).replace('.', ','));
  const [drop, setDrop] = useState(String(r.dropM).replace('.', ','));
  const set = (patch: Partial<typeof r>) => update((p) => ({ ...p, routing: { ...r, ...(p.routing ?? {}), ...patch } }));
  return (
    <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
      <View>
        <Text style={s.label}>Folga (%)</Text>
        <TextInput
          value={slack}
          keyboardType="decimal-pad"
          onChangeText={(t) => {
            setSlack(t);
            set({ slackPct: parseNum(t) });
          }}
          style={[s.input, { width: 110 }]}
        />
      </View>
      <View>
        <Text style={s.label}>Descida por ponta (m)</Text>
        <TextInput
          value={drop}
          keyboardType="decimal-pad"
          onChangeText={(t) => {
            setDrop(t);
            set({ dropM: parseNum(t) });
          }}
          style={[s.input, { width: 110 }]}
        />
      </View>
    </View>
  );
}

const FIELDS: Field[] = ['tag', 'from', 'to', 'type', 'size', 'length'];

/** Confere/corrige quais colunas do arquivo são TAG, origem, destino etc. */
function ColumnMapper({ schedule, onCancel, onConfirm }: { schedule: Schedule; onCancel: () => void; onConfirm: (s: Schedule) => void }) {
  const [map, setMap] = useState<ColumnMap>(schedule.map);
  const columns = schedule.header.map((h, i) => h || `Coluna ${i + 1}`);
  const preview = scheduleToCables({ ...schedule, map }).slice(0, 5);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={s.backdrop}>
        <View style={[s.dialog, { maxWidth: 640, maxHeight: '90%' }]}>
          <Text style={s.dialogTitle}>Colunas do cable schedule</Text>
          <Text style={[s.muted, { marginBottom: 8 }]} numberOfLines={1}>
            {schedule.source} · {schedule.rows.length} linha(s)
          </Text>
          <ScrollView>
            {FIELDS.map((f) => (
              <View key={f} style={{ marginBottom: 10 }}>
                <Text style={s.label}>
                  {FIELD_LABEL[f]}
                  {f === 'from' || f === 'to' ? ' *' : ''}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <Chip label="—" active={map[f] == null} onPress={() => setMap((m) => ({ ...m, [f]: undefined }))} />
                  {columns.map((c, i) => (
                    <Chip key={i} label={c} active={map[f] === i} onPress={() => setMap((m) => ({ ...m, [f]: i }))} />
                  ))}
                </ScrollView>
              </View>
            ))}
            <Text style={[s.label, { marginTop: 4 }]}>Prévia</Text>
            {preview.length ? (
              preview.map((c) => (
                <Text key={c.id} style={{ color: C.text, marginBottom: 4 }} numberOfLines={1}>
                  <Text style={{ fontWeight: '700' }}>{c.tag}</Text> {c.from} → {c.to}
                  {c.type || c.size ? ` · ${[c.type, c.size].filter(Boolean).join(' ')}` : ''}
                  {c.length ? ` · ${qty(c.length)} m` : ''}
                </Text>
              ))
            ) : (
              <Text style={s.muted}>Escolha as colunas de origem e destino.</Text>
            )}
          </ScrollView>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <Button title="Cancelar" variant="ghost" small onPress={onCancel} />
            <Button
              title="Importar"
              small
              disabled={map.from == null || map.to == null || !preview.length}
              onPress={() => onConfirm({ ...schedule, map })}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
