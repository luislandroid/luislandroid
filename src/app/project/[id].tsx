import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { CablesTab } from '../../components/CablesTab';
import { ItemEditor } from '../../components/ItemEditor';
import { Button, C, Card, Field, confirm, notify, s } from '../../components/ui';
import { useImageUri } from '../../components/useImageUri';
import { PALETTE, money, parseNum, qty, uid } from '../../lib/format';
import { summarize } from '../../lib/geometry';
import { deleteImage, saveImage } from '../../lib/imageStore';
import { canImportPdf, pickImages, takePhoto, type ImportedImage } from '../../lib/importPlans';
import { pickPdf } from '../../lib/pdf';
import { exportCsv, exportPdf } from '../../lib/report';
import { useProject } from '../../lib/store';
import type { Item, Project, Sheet } from '../../lib/types';

type Tab = 'plantas' | 'itens' | 'orcamento' | 'cabos';

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { project, update } = useProject(id);
  const [tab, setTab] = useState<Tab>('plantas');

  if (!project) {
    return (
      <View style={{ padding: 24 }}>
        <Stack.Screen options={{ title: 'Projeto' }} />
        <Text style={s.muted}>Projeto não encontrado.</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: project.name }} />
      <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderColor: C.border }}>
        {(
          [
            ['plantas', `Plantas (${project.sheets.length})`],
            ['itens', `Itens (${project.items.length})`],
            ['orcamento', 'Orçamento'],
            ['cabos', `Cabos (${project.cables?.length ?? 0})`],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={{
              flex: 1,
              paddingVertical: 14,
              alignItems: 'center',
              borderBottomWidth: 3,
              borderColor: tab === key ? C.primary : 'transparent',
            }}
          >
            <Text style={{ fontWeight: '800', color: tab === key ? C.text : C.muted }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, maxWidth: 960, width: '100%', alignSelf: 'center' }}>
        {tab === 'plantas' && <SheetsTab project={project} update={update} />}
        {tab === 'itens' && <ItemsTab project={project} update={update} />}
        {tab === 'orcamento' && <BudgetTab project={project} update={update} />}
        {tab === 'cabos' && <CablesTab project={project} update={update} />}
      </ScrollView>
    </View>
  );
}

type TabProps = { project: Project; update: (fn: (p: Project) => Project) => void };

function SheetsTab({ project, update }: TabProps) {
  const [busy, setBusy] = useState(false);

  const add = async (source: () => Promise<ImportedImage[]>) => {
    try {
      setBusy(true);
      const images = await source();
      const sheets: Sheet[] = [];
      for (const img of images) {
        const id = uid();
        const imageRef = await saveImage(id, img.base64);
        sheets.push({ id, name: img.name, imageRef, width: img.width, height: img.height });
      }
      if (sheets.length) update((p) => ({ ...p, sheets: [...p.sheets, ...sheets] }));
    } catch (e) {
      notify('Não foi possível importar', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (sheet: Sheet) => {
    if (
      !(await confirm(
        `Excluir a planta "${sheet.name}"?`,
        'As medições, eletrocalhas e posições de equipamentos dela também serão apagadas.',
      ))
    )
      return;
    await deleteImage(sheet.imageRef);
    update((p) => ({
      ...p,
      sheets: p.sheets.filter((x) => x.id !== sheet.id),
      measurements: p.measurements.filter((m) => m.sheetId !== sheet.id),
      equipment: p.equipment?.map((e) => (e.sheetId === sheet.id ? { ...e, sheetId: undefined, pos: undefined } : e)),
      trays: p.trays?.filter((x) => x.sheetId !== sheet.id),
    }));
  };

  return (
    <View>
      <Card style={{ marginBottom: 16 }}>
        <Text style={[s.h2, { marginBottom: 4 }]}>Importar plantas</Text>
        <Text style={[s.muted, { marginBottom: 12 }]}>
          Imagens PNG/JPG, prints ou fotos da planta{canImportPdf ? ', ou PDF com várias páginas' : ''}.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button title="Imagem" icon="🖼" small onPress={() => add(pickImages)} disabled={busy} />
          {canImportPdf ? <Button title="PDF" icon="📄" small onPress={() => add(pickPdf)} disabled={busy} /> : null}
          {Platform.OS !== 'web' ? (
            <Button title="Câmera" icon="📷" small variant="secondary" onPress={() => add(takePhoto)} disabled={busy} />
          ) : null}
          {busy ? <ActivityIndicator color={C.primary} /> : null}
        </View>
      </Card>
      {project.sheets.length === 0 ? (
        <Text style={[s.muted, { textAlign: 'center', marginTop: 12 }]}>Nenhuma planta importada.</Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {project.sheets.map((sheet) => (
            <SheetCard
              key={sheet.id}
              sheet={sheet}
              measurements={project.measurements.filter((m) => m.sheetId === sheet.id).length}
              onOpen={() => router.push(`/takeoff/${project.id}?sheet=${sheet.id}`)}
              onDelete={() => remove(sheet)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function SheetCard({
  sheet,
  measurements,
  onOpen,
  onDelete,
}: {
  sheet: Sheet;
  measurements: number;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const uri = useImageUri(sheet.imageRef);
  return (
    <Pressable onPress={onOpen} style={{ width: 280, maxWidth: '100%', flexGrow: 1 }}>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <View style={{ height: 170, backgroundColor: '#E5E7EB' }}>
          {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : null}
        </View>
        <View style={{ padding: 12, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: C.text }} numberOfLines={1}>
              {sheet.name}
            </Text>
            <Text style={[s.muted, { fontSize: 12, marginTop: 2 }]}>
              {sheet.pixelsPerMeter ? '✓ Escala calibrada' : '⚠ Sem escala'} · {measurements} medição(ões)
            </Text>
          </View>
          <Pressable onPress={onDelete} hitSlop={10}>
            <Text style={{ color: C.danger, fontWeight: '700' }}>Excluir</Text>
          </Pressable>
        </View>
      </Card>
    </Pressable>
  );
}

const TYPE_LABEL = { area: 'Área', linear: 'Linear', count: 'Contagem' };

function ItemsTab({ project, update }: TabProps) {
  const [editing, setEditing] = useState<Item | null>(null);
  const isNew = editing ? !project.items.some((i) => i.id === editing.id) : false;
  const { rows } = summarize(project);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
        <Text style={[s.h2, { flex: 1 }]}>Itens de orçamento</Text>
        <Button
          title="Novo item"
          icon="＋"
          small
          onPress={() =>
            setEditing({
              id: uid(),
              name: '',
              type: 'area',
              color: PALETTE[project.items.length % PALETTE.length],
              unitPrice: 0,
              wastePct: 0,
            })
          }
        />
      </View>
      {rows.map((r) => (
        <Pressable key={r.item.id} onPress={() => setEditing(r.item)}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, paddingVertical: 12 }}>
            <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: r.item.color, marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: C.text }}>{r.item.name}</Text>
              <Text style={[s.muted, { fontSize: 12 }]}>
                {TYPE_LABEL[r.item.type]} · {money(r.item.unitPrice)}/{r.unit}
                {r.item.wastePct ? ` · perda ${qty(r.item.wastePct)}%` : ''}
              </Text>
            </View>
            <Text style={{ fontWeight: '700', color: C.text }}>
              {qty(r.measured)} {r.unit}
            </Text>
          </Card>
        </Pressable>
      ))}
      {editing ? (
        <ItemEditor
          key={editing.id}
          item={editing}
          lockType={project.measurements.some((m) => m.itemId === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(item) => {
            update((p) => ({
              ...p,
              items: isNew ? [...p.items, item] : p.items.map((i) => (i.id === item.id ? item : i)),
            }));
            setEditing(null);
          }}
          onDelete={
            isNew
              ? undefined
              : async (item) => {
                  if (!(await confirm(`Excluir "${item.name}"?`, 'As medições desse item também serão apagadas.'))) return;
                  update((p) => ({
                    ...p,
                    items: p.items.filter((i) => i.id !== item.id),
                    measurements: p.measurements.filter((m) => m.itemId !== item.id),
                  }));
                  setEditing(null);
                }
          }
        />
      ) : null}
    </View>
  );
}

function BudgetTab({ project, update }: TabProps) {
  const { rows, direct, bdi, total } = summarize(project);
  const [bdiText, setBdiText] = useState(String(project.bdiPct).replace('.', ','));
  const pending = rows.reduce((n, r) => n + r.uncalibrated, 0);
  const used = rows.filter((r) => r.count > 0);

  const run = (fn: (p: Project) => Promise<void>) => fn(project).catch((e) => notify('Erro ao exportar', (e as Error).message));

  return (
    <View style={{ gap: 16 }}>
      <Card>
        <Field label="Obra" value={project.name} onChangeText={(name) => update((p) => ({ ...p, name }))} />
        <Field label="Cliente" value={project.client} onChangeText={(client) => update((p) => ({ ...p, client }))} />
        <Field label="Endereço" value={project.address} onChangeText={(address) => update((p) => ({ ...p, address }))} />
      </Card>

      {pending > 0 ? (
        <Card style={{ borderColor: '#F59E0B', backgroundColor: '#FFFBEB' }}>
          <Text style={{ color: '#92400E' }}>
            {pending} medição(ões) estão em plantas sem escala e não entram no total. Calibre a escala na tela de medição.
          </Text>
        </Card>
      ) : null}

      <Card style={{ padding: 0 }}>
        {used.length === 0 ? (
          <Text style={[s.muted, { padding: 16 }]}>Meça algo nas plantas para gerar o orçamento.</Text>
        ) : (
          used.map((r) => (
            <View
              key={r.item.id}
              style={{ flexDirection: 'row', padding: 14, borderBottomWidth: 1, borderColor: C.border, alignItems: 'center' }}
            >
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: r.item.color, marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: C.text }}>{r.item.name}</Text>
                <Text style={[s.muted, { fontSize: 12 }]}>
                  {qty(r.withWaste)} {r.unit} × {money(r.item.unitPrice)}
                  {r.item.wastePct ? ` (inclui ${qty(r.item.wastePct)}% de perda)` : ''}
                </Text>
              </View>
              <Text style={{ fontWeight: '800', color: C.text }}>{money(r.subtotal)}</Text>
            </View>
          ))
        )}
        <View style={{ padding: 14, gap: 8 }}>
          <Row label="Custo direto" value={money(direct)} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, color: C.muted }}>BDI (%)</Text>
            <TextInput
              value={bdiText}
              onChangeText={(t) => {
                setBdiText(t);
                update((p) => ({ ...p, bdiPct: parseNum(t) }));
              }}
              keyboardType="decimal-pad"
              style={[s.input, { width: 80, paddingVertical: 6, textAlign: 'right', marginRight: 12 }]}
            />
            <Text style={{ color: C.text, fontWeight: '700' }}>{money(bdi)}</Text>
          </View>
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: C.text }}>Total</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: C.primary }}>{money(total)}</Text>
          </View>
        </View>
      </Card>

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Button title="Exportar PDF" icon="📄" onPress={() => run(exportPdf)} />
        <Button title="Exportar planilha (CSV)" icon="📊" variant="secondary" onPress={() => run(exportCsv)} />
      </View>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      <Text style={{ flex: 1, color: C.muted }}>{label}</Text>
      <Text style={{ color: C.text, fontWeight: '700' }}>{value}</Text>
    </View>
  );
}
