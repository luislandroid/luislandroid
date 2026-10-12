import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { AiReviewPanel, type AiReview } from '../../components/AiReviewPanel';
import { ItemEditor } from '../../components/ItemEditor';
import { PlanCanvas, type Shape } from '../../components/PlanCanvas';
import { Button, C, Chip, PromptModal, notify, s } from '../../components/ui';
import { useImageUri } from '../../components/useImageUri';
import { rescale, runAiTakeoff } from '../../lib/ai';
import { PALETTE, parseNum, qty, uid } from '../../lib/format';
import { dist, hitTest, itemQuantity, polygonArea, polylineLength, unitFor } from '../../lib/geometry';
import { useProject, useStore } from '../../lib/store';
import type { Item, Measurement, Point, Project, Sheet } from '../../lib/types';

type Tool = 'pan' | 'measure' | 'scale';

export default function TakeoffScreen() {
  const { projectId, sheet: sheetParam } = useLocalSearchParams<{ projectId: string; sheet?: string }>();
  const { project, update } = useProject(projectId);
  const [sheetId, setSheetId] = useState(sheetParam);
  const [activeItemId, setActiveItemId] = useState<string | undefined>();
  const sheet = project?.sheets.find((x) => x.id === sheetId) ?? project?.sheets[0];

  if (!project || !sheet) {
    return (
      <View style={{ padding: 24 }}>
        <Stack.Screen options={{ title: 'Medição' }} />
        <Text style={s.muted}>Planta não encontrada.</Text>
      </View>
    );
  }
  // key: trocar de planta zera desenho, zoom e seleção.
  return (
    <SheetTakeoff
      key={sheet.id}
      project={project}
      sheet={sheet}
      update={update}
      onSelectSheet={setSheetId}
      activeItemId={activeItemId}
      onSelectItem={setActiveItemId}
    />
  );
}

type SheetTakeoffProps = {
  project: Project;
  sheet: Sheet;
  update: (fn: (p: Project) => Project) => void;
  onSelectSheet: (id: string) => void;
  activeItemId: string | undefined;
  onSelectItem: (id: string) => void;
};

function SheetTakeoff({ project, sheet, update, onSelectSheet, activeItemId, onSelectItem }: SheetTakeoffProps) {
  const { settings } = useStore();
  const { width: winW } = useWindowDimensions();
  const wide = winW >= 900;
  const uri = useImageUri(sheet.imageRef);

  // Planta sem escala já começa na ferramenta de calibração.
  const [tool, setTool] = useState<Tool>(sheet.pixelsPerMeter ? 'measure' : 'scale');
  const [draft, setDraft] = useState<Point[]>([]);
  const [calib, setCalib] = useState<Point[]>([]);
  const [askMeters, setAskMeters] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const [newItem, setNewItem] = useState<Item | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  /** Zoom relativo ao "ajustar à tela". */
  const [zoomMul, setZoomMul] = useState(1);
  const [aiBusy, setAiBusy] = useState(false);
  const [review, setReview] = useState<AiReview | null>(null);

  const item = project.items.find((i) => i.id === activeItemId) ?? project.items[0];
  const setActiveItemId = onSelectItem;
  const ppm = sheet.pixelsPerMeter;

  const fitZoom = box.w ? Math.min(box.w / sheet.width, box.h / sheet.height) : 0;
  const zoom = fitZoom * zoomMul;

  const sheetMeasurements = useMemo(() => project.measurements.filter((m) => m.sheetId === sheet.id), [project.measurements, sheet.id]);
  const itemsById = useMemo(() => new Map(project.items.map((i) => [i.id, i])), [project.items]);

  const fmtQ = (m: Measurement) => {
    const it = itemsById.get(m.itemId);
    if (!it) return '';
    const q = itemQuantity(m, it, sheet);
    return q == null ? 'sem escala' : `${qty(q)} ${unitFor(it)}`;
  };

  const shapes: Shape[] = sheetMeasurements.map((m) => {
    const it = itemsById.get(m.itemId);
    const selected = m.id === selectedId;
    const showLabel = m.type === 'area' || selected;
    return {
      id: m.id,
      type: m.type,
      points: m.points,
      color: it?.color ?? '#999',
      selected,
      label: showLabel && m.type !== 'count' ? [m.label, ppm ? fmtQ(m) : ''].filter(Boolean).join(' · ') : undefined,
    };
  });
  if (review) {
    review.rooms.forEach(
      (r, i) => r.checked && shapes.push({ id: `ai-r${i}`, type: 'area', points: r.points, color: '#7C3AED', dashed: true, label: r.name }),
    );
    review.counts.forEach((c, i) => c.checked && shapes.push({ id: `ai-c${i}`, type: 'count', points: c.points, color: '#7C3AED' }));
  }

  const addMeasurement = (m: Omit<Measurement, 'id' | 'sheetId'>) =>
    update((p) => ({ ...p, measurements: [...p.measurements, { ...m, id: uid(), sheetId: sheet.id }] }));

  const onTap = (pt: Point) => {
    if (review) return;
    if (tool === 'scale') {
      const next = calib.length >= 2 ? [pt] : [...calib, pt];
      setCalib(next);
      if (next.length === 2) setAskMeters(true);
      return;
    }
    if (tool === 'pan') {
      setSelectedId(hitTest(pt, sheetMeasurements, 12 / zoom)?.id ?? null);
      return;
    }
    if (!item) return notify('Crie um item de orçamento primeiro.');
    if (item.type === 'count') {
      addMeasurement({ itemId: item.id, type: 'count', points: [pt], source: 'manual' });
      return;
    }
    setDraft((d) => [...d, pt]);
  };

  const finishDraft = () => {
    if (!item) return;
    const min = item.type === 'area' ? 3 : 2;
    if (draft.length < min) return notify(item.type === 'area' ? 'Marque pelo menos 3 pontos.' : 'Marque pelo menos 2 pontos.');
    addMeasurement({ itemId: item.id, type: item.type, points: draft, source: 'manual' });
    setDraft([]);
  };

  const draftValue = () => {
    if (!item || !draft.length) return '';
    if (!ppm) return `${draft.length} ponto(s)`;
    if (item.type === 'area') return draft.length >= 3 ? `${qty(polygonArea(draft) / ppm ** 2)} m²` : `${draft.length} ponto(s)`;
    const len = polylineLength(draft) / ppm;
    return item.height ? `${qty(len)} m → ${qty(len * item.height)} m²` : `${qty(len)} m`;
  };

  const startAi = async () => {
    if (!uri) return;
    setAiBusy(true);
    try {
      const { result, aiWidth } = await runAiTakeoff(uri, settings);
      const f = sheet.width / aiWidth;
      setReview({
        scale: result.scale
          ? {
              p1: rescale(result.scale.p1, f),
              p2: rescale(result.scale.p2, f),
              meters: result.scale.meters,
              evidence: result.scale.evidence,
              checked: !ppm,
            }
          : null,
        rooms: result.rooms
          .filter((r) => r.polygon.length >= 3)
          .map((r) => ({ name: r.name, points: r.polygon.map((p) => rescale(p, f)), checked: true })),
        counts: result.counts
          .filter((c) => c.points.length)
          .map((c) => ({ category: c.category, points: c.points.map((p) => rescale(p, f)), checked: true })),
        notes: result.notes,
        roomItemId: project.items.find((i) => i.type === 'area')?.id ?? null,
      });
      setDraft([]);
      setSelectedId(null);
    } catch (e) {
      notify('Takeoff com IA', (e as Error).message);
    } finally {
      setAiBusy(false);
    }
  };

  const applyReview = (r: AiReview) => {
    update((p) => {
      let items = [...p.items];
      let sheets = p.sheets;
      const ms: Measurement[] = [];
      if (r.scale?.checked && r.scale.meters > 0) {
        const newPpm = dist(r.scale.p1, r.scale.p2) / r.scale.meters;
        sheets = sheets.map((x) => (x.id === sheet.id ? { ...x, pixelsPerMeter: newPpm } : x));
      }
      const rooms = r.rooms.filter((x) => x.checked);
      if (rooms.length) {
        let roomItem = items.find((i) => i.id === r.roomItemId && i.type === 'area');
        if (!roomItem) {
          roomItem = {
            id: uid(),
            name: 'Piso (IA)',
            type: 'area',
            color: PALETTE[items.length % PALETTE.length],
            unitPrice: 0,
            wastePct: 10,
          };
          items.push(roomItem);
        }
        for (const room of rooms)
          ms.push({ id: uid(), sheetId: sheet.id, itemId: roomItem.id, type: 'area', points: room.points, label: room.name, source: 'ai' });
      }
      for (const c of r.counts.filter((x) => x.checked)) {
        let it = items.find((i) => i.type === 'count' && i.name.toLowerCase() === c.category.toLowerCase());
        if (!it) {
          it = { id: uid(), name: c.category, type: 'count', color: PALETTE[items.length % PALETTE.length], unitPrice: 0, wastePct: 0 };
          items.push(it);
        }
        for (const pt of c.points) ms.push({ id: uid(), sheetId: sheet.id, itemId: it.id, type: 'count', points: [pt], source: 'ai' });
      }
      return { ...p, items, sheets, measurements: [...p.measurements, ...ms] };
    });
    setReview(null);
    setTool('pan');
  };

  const selected = sheetMeasurements.find((m) => m.id === selectedId);
  const deleteMeasurement = (id: string) => {
    update((p) => ({ ...p, measurements: p.measurements.filter((m) => m.id !== id) }));
    if (selectedId === id) setSelectedId(null);
  };
  const undoLast = () => {
    if (draft.length) return setDraft((d) => d.slice(0, -1));
    const last = sheetMeasurements[sheetMeasurements.length - 1];
    if (last) deleteMeasurement(last.id);
  };

  const list = (
    <View style={{ flex: 1 }}>
      <Text style={[s.h2, { padding: 12 }]}>Medições nesta planta</Text>
      <ScrollView>
        {project.items
          .filter((it) => sheetMeasurements.some((m) => m.itemId === it.id))
          .map((it) => {
            const ms = sheetMeasurements.filter((m) => m.itemId === it.id);
            const total = ms.reduce((acc, m) => acc + (itemQuantity(m, it, sheet) ?? 0), 0);
            return (
              <View key={it.id} style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: it.color, marginRight: 8 }} />
                  <Text style={{ flex: 1, fontWeight: '800', color: C.text }} numberOfLines={1}>
                    {it.name}
                  </Text>
                  <Text style={{ fontWeight: '800', color: C.text }}>
                    {qty(total)} {unitFor(it)}
                  </Text>
                </View>
                {it.type !== 'count'
                  ? ms.map((m, i) => (
                      <Pressable
                        key={m.id}
                        onPress={() => {
                          setSelectedId(m.id);
                          setTool('pan');
                        }}
                        style={{
                          flexDirection: 'row',
                          paddingVertical: 4,
                          paddingLeft: 18,
                          backgroundColor: m.id === selectedId ? '#FFF4EC' : undefined,
                        }}
                      >
                        <Text style={{ flex: 1, color: C.muted }} numberOfLines={1}>
                          {m.label || `#${i + 1}`}
                          {m.source === 'ai' ? ' ✦' : ''}
                        </Text>
                        <Text style={{ color: C.muted }}>{fmtQ(m)}</Text>
                      </Pressable>
                    ))
                  : null}
              </View>
            );
          })}
        {sheetMeasurements.length === 0 ? <Text style={[s.muted, { paddingHorizontal: 12 }]}>Nenhuma medição ainda.</Text> : null}
      </ScrollView>
    </View>
  );

  const hint =
    tool === 'scale'
      ? calib.length === 0
        ? 'Calibrar escala: toque no início de uma cota conhecida.'
        : 'Agora toque no fim da cota.'
      : tool === 'pan'
        ? 'Arraste para navegar. Toque numa medição para selecionar.'
        : item?.type === 'count'
          ? `Toque em cada ocorrência de "${item.name}" para contar.`
          : item?.type === 'area'
            ? 'Toque nos cantos do ambiente e depois em Concluir.'
            : 'Toque nos pontos da linha e depois em Concluir.';

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: sheet.name,
          headerRight: () => (
            <Pressable
              onPress={startAi}
              disabled={aiBusy || !uri}
              hitSlop={10}
              style={{ paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }}
            >
              {aiBusy ? <ActivityIndicator color="#fff" style={{ marginRight: 6 }} /> : null}
              <Text style={{ color: '#FDBA74', fontWeight: '800', fontSize: 15 }}>{aiBusy ? 'Analisando…' : '✦ Takeoff IA'}</Text>
            </Pressable>
          ),
        }}
      />

      {/* Plantas e itens */}
      <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderColor: C.border, paddingVertical: 8 }}>
        {project.sheets.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, marginBottom: 8 }}>
            {project.sheets.map((x) => (
              <Chip key={x.id} label={`📄 ${x.name}`} active={x.id === sheet.id} onPress={() => onSelectSheet(x.id)} />
            ))}
          </ScrollView>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
          {project.items.map((it) => (
            <Chip
              key={it.id}
              label={`${it.name} (${unitFor(it)})`}
              color={it.color}
              active={it.id === item?.id && tool === 'measure'}
              onPress={() => {
                setActiveItemId(it.id);
                setTool('measure');
                setDraft([]);
                setCalib([]);
              }}
            />
          ))}
          <Chip
            label="＋ Item"
            onPress={() =>
              setNewItem({
                id: uid(),
                name: '',
                type: 'area',
                color: PALETTE[project.items.length % PALETTE.length],
                unitPrice: 0,
                wastePct: 0,
              })
            }
          />
        </ScrollView>
      </View>

      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ flex: 1 }} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          {uri && zoom ? (
            <PlanCanvas
              uri={uri}
              width={sheet.width}
              height={sheet.height}
              zoom={zoom}
              shapes={shapes}
              draft={item && draft.length ? { id: 'draft', type: item.type, points: draft, color: item.color } : null}
              calib={tool === 'scale' ? calib : []}
              onTap={onTap}
            />
          ) : (
            <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />
          )}

          {/* Barra de status flutuante */}
          <View style={{ position: 'absolute', top: 8, left: 8, right: 8, alignItems: 'flex-start' }} pointerEvents="box-none">
            <View
              style={{
                backgroundColor: 'rgba(15,42,67,0.92)',
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: 8,
                maxWidth: '100%',
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '600' }}>{review ? 'Revise o resultado da IA (roxo) e aplique.' : hint}</Text>
              <Text style={{ color: ppm ? '#86EFAC' : '#FCD34D', fontSize: 12, marginTop: 2 }}>
                {ppm ? `Escala: 1 m = ${qty(ppm)} px` : '⚠ Sem escala — áreas e comprimentos não são calculados'}
              </Text>
            </View>
          </View>

          {draft.length ? (
            <View style={styles.floatBar}>
              <Text style={{ color: C.text, fontWeight: '800', flex: 1 }}>{draftValue()}</Text>
              <Button title="Desfazer" small variant="ghost" onPress={() => setDraft((d) => d.slice(0, -1))} />
              <Button title="Cancelar" small variant="ghost" onPress={() => setDraft([])} />
              <Button title="Concluir" small onPress={finishDraft} />
            </View>
          ) : selected ? (
            <View style={styles.floatBar}>
              <Text style={{ color: C.text, fontWeight: '800', flex: 1 }} numberOfLines={1}>
                {itemsById.get(selected.itemId)?.name}
                {selected.label ? ` · ${selected.label}` : ''} — {fmtQ(selected)}
              </Text>
              <Button title="Excluir" small variant="danger" onPress={() => deleteMeasurement(selected.id)} />
              <Button title="Fechar" small variant="ghost" onPress={() => setSelectedId(null)} />
            </View>
          ) : null}

          {showList && !wide ? (
            <View
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: '55%',
                backgroundColor: '#fff',
                borderTopLeftRadius: 16,
                borderTopRightRadius: 16,
                borderWidth: 1,
                borderColor: C.border,
              }}
            >
              {list}
            </View>
          ) : null}

          {review ? (
            <AiReviewPanel
              review={review}
              items={project.items}
              pixelsPerMeter={ppm}
              onChange={setReview}
              onApply={applyReview}
              onCancel={() => setReview(null)}
            />
          ) : null}
        </View>
        {wide ? <View style={{ width: 320, backgroundColor: '#fff', borderLeftWidth: 1, borderColor: C.border }}>{list}</View> : null}
      </View>

      {/* Ferramentas */}
      <ScrollView
        horizontal
        style={{ flexGrow: 0, backgroundColor: C.navy }}
        contentContainerStyle={{ padding: 8, gap: 6, alignItems: 'center' }}
        showsHorizontalScrollIndicator={false}
      >
        <ToolBtn
          label="✋ Navegar"
          active={tool === 'pan'}
          onPress={() => {
            setTool('pan');
            setDraft([]);
            setCalib([]);
          }}
        />
        <ToolBtn
          label="✏️ Medir"
          active={tool === 'measure'}
          onPress={() => {
            setTool('measure');
            setCalib([]);
            setSelectedId(null);
          }}
        />
        <ToolBtn
          label="📐 Escala"
          active={tool === 'scale'}
          onPress={() => {
            setTool('scale');
            setDraft([]);
            setCalib([]);
            setSelectedId(null);
          }}
        />
        <View style={{ width: 1, height: 24, backgroundColor: '#334E68', marginHorizontal: 4 }} />
        <ToolBtn label="－" onPress={() => setZoomMul((z) => Math.max(0.5, z / 1.4))} />
        <ToolBtn label="＋" onPress={() => setZoomMul((z) => Math.min(12, z * 1.4))} />
        <ToolBtn label="⤢ Ajustar" onPress={() => setZoomMul(1)} />
        <ToolBtn label="↶ Desfazer" onPress={undoLast} />
        {!wide ? (
          <ToolBtn label={`☰ Lista (${sheetMeasurements.length})`} active={showList} onPress={() => setShowList((v) => !v)} />
        ) : null}
      </ScrollView>

      <PromptModal
        visible={askMeters}
        title="Medida real"
        message="Quantos metros tem a distância marcada? (ex.: 3,50)"
        keyboardType="decimal-pad"
        onCancel={() => {
          setAskMeters(false);
          setCalib([]);
        }}
        onSubmit={(text) => {
          const meters = parseNum(text);
          setAskMeters(false);
          if (!(meters > 0) || calib.length !== 2) return notify('Valor inválido.');
          const newPpm = dist(calib[0], calib[1]) / meters;
          update((p) => ({ ...p, sheets: p.sheets.map((x) => (x.id === sheet.id ? { ...x, pixelsPerMeter: newPpm } : x)) }));
          setCalib([]);
          setTool('measure');
        }}
      />

      {newItem ? (
        <ItemEditor
          key={newItem.id}
          item={newItem}
          onClose={() => setNewItem(null)}
          onSave={(it) => {
            update((p) => ({ ...p, items: [...p.items, it] }));
            setActiveItemId(it.id);
            setTool('measure');
            setNewItem(null);
          }}
        />
      ) : null}
    </View>
  );
}

function ToolBtn({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, backgroundColor: active ? C.primary : '#1E3A5F' }}
    >
      <Text style={{ color: '#fff', fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

const styles = {
  floatBar: {
    position: 'absolute' as const,
    left: 8,
    right: 8,
    bottom: 8,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 8,
    paddingLeft: 14,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
};
