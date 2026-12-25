import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { PlanCanvas, type Shape } from '../../components/PlanCanvas';
import { Button, C, Chip, notify, s } from '../../components/ui';
import { useImageUri } from '../../components/useImageUri';
import { rescale, runAiLocate } from '../../lib/ai';
import { qty, uid } from '../../lib/format';
import { dist, distToSegment } from '../../lib/geometry';
import { STATUS_LABEL, routeProject, snapOrtho, tagList, type CableRoute, type TagInfo } from '../../lib/routing';
import { canReadPixels, readPixels } from '../../lib/pixels';
import { normTag } from '../../lib/schedule';
import { detectTrays, sampleColor } from '../../lib/trayDetect';
import { useProject, useStore } from '../../lib/store';
import type { Point, Project, Sheet } from '../../lib/types';

type Tool = 'select' | 'place' | 'tray' | 'erase' | 'detect';

export default function RoutingScreen() {
  const { projectId, sheet: sheetParam } = useLocalSearchParams<{ projectId: string; sheet?: string }>();
  const { project, update } = useProject(projectId);
  const [sheetId, setSheetId] = useState(sheetParam);
  const firstWithEquipment = project?.sheets.find((x) => project.equipment?.some((e) => e.sheetId === x.id && e.pos));
  const sheet = project?.sheets.find((x) => x.id === sheetId) ?? firstWithEquipment ?? project?.sheets[0];

  if (!project || !sheet) {
    return (
      <View style={{ padding: 24 }}>
        <Stack.Screen options={{ title: 'Rotas de cabos' }} />
        <Text style={s.muted}>Importe uma planta primeiro.</Text>
      </View>
    );
  }
  return <SheetRouting key={sheet.id} project={project} sheet={sheet} update={update} onSelectSheet={setSheetId} />;
}

type Props = {
  project: Project;
  sheet: Sheet;
  update: (fn: (p: Project) => Project) => void;
  onSelectSheet: (id: string) => void;
};

function SheetRouting({ project, sheet, update, onSelectSheet }: Props) {
  const { settings } = useStore();
  const { width: winW } = useWindowDimensions();
  const wide = winW >= 900;
  const uri = useImageUri(sheet.imageRef);

  const [tool, setTool] = useState<Tool>('select');
  const [draft, setDraft] = useState<Point[]>([]);
  const [selCable, setSelCable] = useState<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  const [selTag, setSelTag] = useState<string | null>(null);
  const [listTab, setListTab] = useState<'cabos' | 'equip'>('cabos');
  const [showList, setShowList] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const ppm = sheet.pixelsPerMeter;

  const result = useMemo(() => routeProject(project), [project]);
  const tags = useMemo(() => tagList(project), [project]);
  const net = result.networks.get(sheet.id);
  const sheetEquipment = (project.equipment ?? []).filter((e) => e.sheetId === sheet.id && e.pos);
  const sheetTrays = (project.trays ?? []).filter((t) => t.sheetId === sheet.id);
  const route = result.routes.find((r) => r.cable.id === selCable);
  const edge = net?.edges.find((e) => e.id === selEdge);
  const tagInfo = tags.find((t) => t.key === selTag);

  const highlight = new Set<string>();
  if (route) [route.cable.from, route.cable.to].forEach((t) => highlight.add(normTag(t)));
  if (selTag) highlight.add(selTag);

  const shapes: Shape[] = [];
  for (const e of net?.edges ?? []) {
    const n = e.cables.length;
    shapes.push({
      id: `edge-${e.id}`,
      type: 'linear',
      points: [net!.nodes[e.a], net!.nodes[e.b]],
      color: e.kind === 'tray' ? '#475569' : '#F59E0B',
      width: n ? 3 + 2 * Math.sqrt(n) : 2,
      dashed: !n,
      selected: e.id === selEdge,
      label: e.id === selEdge ? `${e.id} · ${n} cabo(s)` : undefined,
    });
  }
  if (route?.sheetId === sheet.id && route.points.length > 1)
    shapes.push({ id: 'route', type: 'linear', points: route.points, color: '#2563EB', width: 5 });
  for (const e of sheetEquipment) {
    const on = highlight.has(normTag(e.tag));
    shapes.push({
      id: `eq-${e.id}`,
      type: 'count',
      points: [e.pos!],
      color: on ? '#DC2626' : '#0F2A43',
      selected: on,
      label: e.tag,
      labelDy: -16,
    });
  }

  const routeLabel = (r: CableRoute) =>
    r.status !== 'ok' ? STATUS_LABEL[r.status] : r.lengthM != null ? `${qty(r.lengthM)} m` : `${Math.round(r.lengthPx)} px (sem escala)`;

  const placeTag = (info: TagInfo, pt: Point) => {
    update((p) => {
      const equipment = [...(p.equipment ?? [])];
      const i = equipment.findIndex((e) => normTag(e.tag) === info.key);
      if (i >= 0) equipment[i] = { ...equipment[i], sheetId: sheet.id, pos: pt, source: 'manual' };
      else equipment.push({ id: uid(), tag: info.tag, sheetId: sheet.id, pos: pt, source: 'manual' });
      return { ...p, equipment };
    });
    // Segue para o próximo equipamento ainda não localizado.
    const next = tags.find((t) => !t.located && t.key !== info.key);
    if (next) setSelTag(next.key);
    else {
      setSelTag(info.key);
      setTool('select');
    }
  };

  const detectByColor = async (pt: Point) => {
    if (!uri) return;
    try {
      const px = await readPixels(uri);
      // A imagem guardada pode ter outro tamanho que o da planta (ex.: reduzida): converte o toque.
      const f = px.width / sheet.width;
      const color = sampleColor(px, { x: Math.round(pt.x * f), y: Math.round(pt.y * f) });
      if (!color) return notify('Detectar eletrocalhas', 'Toque bem em cima do desenho de uma eletrocalha.');
      const found = detectTrays(px, color).map((seg) => seg.map((q) => ({ x: q.x / f, y: q.y / f })));
      if (!found.length)
        return notify('Detectar eletrocalhas', 'Não achei trechos compridos dessa cor. Tente tocar em outro ponto do leito.');
      update((p) => ({
        ...p,
        trays: [
          ...(p.trays ?? []).filter((t) => !(t.sheetId === sheet.id && t.source === 'color')),
          ...found.map((points) => ({ id: uid(), sheetId: sheet.id, points, source: 'color' as const })),
        ],
      }));
      setTool('select');
      notify('Detectar eletrocalhas', `${found.length} trecho(s) encontrados. As rotas passam a usar essas eletrocalhas; apague com ⌫ o que estiver errado.`);
    } catch (e) {
      notify('Detectar eletrocalhas', (e as Error).message);
    }
  };

  const onTap = (pt: Point, zoom: number) => {
    const tol = 16 / zoom;
    if (tool === 'detect') {
      detectByColor(pt);
      return;
    }
    if (tool === 'place') {
      if (tagInfo) placeTag(tagInfo, pt);
      else notify('Escolha um equipamento na lista.');
      return;
    }
    if (tool === 'tray') {
      setDraft((d) => (d.length ? [...d, snapOrtho(d[d.length - 1], pt)] : [pt]));
      return;
    }
    if (tool === 'erase') {
      const hit = [...sheetTrays].reverse().find((t) => t.points.some((q, i) => i > 0 && distToSegment(pt, t.points[i - 1], q) <= tol));
      if (hit) update((p) => ({ ...p, trays: (p.trays ?? []).filter((t) => t.id !== hit.id) }));
      return;
    }
    const eq = sheetEquipment.find((e) => dist(e.pos!, pt) <= tol * 1.4);
    if (eq) {
      setSelTag(normTag(eq.tag));
      setSelCable(null);
      setSelEdge(null);
      return;
    }
    const e = net?.edges.find((x) => distToSegment(pt, net.nodes[x.a], net.nodes[x.b]) <= tol);
    setSelEdge(e?.id ?? null);
    setSelTag(null);
    setSelCable(null);
  };

  const finishTray = () => {
    if (draft.length < 2) return notify('Marque pelo menos 2 pontos.');
    update((p) => ({ ...p, trays: [...(p.trays ?? []), { id: uid(), sheetId: sheet.id, points: draft, source: 'manual' }] }));
    setDraft([]);
  };

  const startAi = async () => {
    if (!uri) return;
    setAiBusy(true);
    try {
      const wanted = tags.filter((t) => !t.located || t.eq?.source === 'ai');
      const { result: ai, aiWidth } = await runAiLocate(
        uri,
        settings,
        wanted.map((t) => t.tag),
      );
      const f = sheet.width / aiWidth;
      const byKey = new Map(wanted.map((t) => [t.key, t]));
      const found = ai.equipment.filter((e) => byKey.has(normTag(e.tag)));
      const trays = ai.trays.filter((t) => t.points.length >= 2);
      update((p) => {
        const equipment = [...(p.equipment ?? [])];
        for (const e of found) {
          const info = byKey.get(normTag(e.tag))!;
          const pos = rescale({ x: e.x, y: e.y }, f);
          const i = equipment.findIndex((x) => normTag(x.tag) === info.key);
          if (i >= 0) equipment[i] = { ...equipment[i], sheetId: sheet.id, pos, source: 'ai' };
          else equipment.push({ id: uid(), tag: info.tag, sheetId: sheet.id, pos, source: 'ai' });
        }
        const keep = (p.trays ?? []).filter((t) => !(t.sheetId === sheet.id && t.source === 'ai'));
        const newTrays = trays.map((t) => ({
          id: uid(),
          sheetId: sheet.id,
          source: 'ai' as const,
          points: t.points.map((q) => rescale(q, f)),
        }));
        return { ...p, equipment, trays: [...keep, ...newTrays] };
      });
      notify(
        'Localizar com IA',
        `${found.length} equipamento(s) e ${trays.length} eletrocalha(s) encontrados.${ai.notes ? `\n\n${ai.notes}` : ''}`,
      );
    } catch (e) {
      notify('Localizar com IA', (e as Error).message);
    } finally {
      setAiBusy(false);
    }
  };

  const cablesOfTag = selTag ? result.routes.filter((r) => normTag(r.cable.from) === selTag || normTag(r.cable.to) === selTag) : [];

  const list = (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: C.border }}>
        {(
          [
            ['cabos', `Cabos (${result.routes.length})`],
            ['equip', `Equipamentos (${tags.length})`],
          ] as const
        ).map(([k, label]) => (
          <Pressable
            key={k}
            onPress={() => setListTab(k)}
            style={{
              flex: 1,
              padding: 12,
              alignItems: 'center',
              borderBottomWidth: 3,
              borderColor: listTab === k ? C.primary : 'transparent',
            }}
          >
            <Text style={{ fontWeight: '800', color: listTab === k ? C.text : C.muted }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {listTab === 'cabos' ? (
        <FlatList
          data={result.routes}
          keyExtractor={(r) => r.cable.id}
          ListEmptyComponent={<Text style={[s.muted, { padding: 12 }]}>Importe o cable schedule na aba Cabos do projeto.</Text>}
          renderItem={({ item: r }) => (
            <Pressable
              onPress={() => {
                setSelCable(r.cable.id);
                setSelEdge(null);
                setSelTag(null);
                setTool('select');
                if (r.sheetId && r.sheetId !== sheet.id) onSelectSheet(r.sheetId);
              }}
              style={{ paddingHorizontal: 12, paddingVertical: 8, backgroundColor: r.cable.id === selCable ? '#EFF6FF' : undefined }}
            >
              <View style={{ flexDirection: 'row' }}>
                <Text style={{ flex: 1, fontWeight: '700', color: C.text }} numberOfLines={1}>
                  {r.cable.tag}
                </Text>
                <Text style={{ color: r.status === 'ok' ? C.text : C.danger, fontSize: 12 }}>{routeLabel(r)}</Text>
              </View>
              <Text style={[s.muted, { fontSize: 12 }]} numberOfLines={1}>
                {r.cable.from} → {r.cable.to}
                {r.sheetId && r.sheetId !== sheet.id ? ' · outra planta' : ''}
              </Text>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={tags}
          keyExtractor={(t) => t.key}
          renderItem={({ item: t }) => {
            const here = t.located && t.eq?.sheetId === sheet.id;
            return (
              <Pressable
                onPress={() => {
                  setSelTag(t.key);
                  setSelCable(null);
                  setSelEdge(null);
                  if (here) setTool('select');
                  else if (t.located && t.eq?.sheetId) onSelectSheet(t.eq.sheetId);
                  else setTool('place');
                }}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  flexDirection: 'row',
                  backgroundColor: t.key === selTag ? '#FEF2F2' : undefined,
                }}
              >
                <Text style={{ flex: 1, fontWeight: '700', color: C.text }} numberOfLines={1}>
                  {t.tag}
                </Text>
                <Text style={{ fontSize: 12, color: here ? C.ok : t.located ? C.muted : '#B45309' }}>
                  {here
                    ? `✓ ${t.eq?.source === 'ai' ? 'IA' : t.eq?.source === 'manual' ? 'manual' : 'PDF'}`
                    : t.located
                      ? 'outra planta'
                      : '⚠ localizar'}
                  {t.cables ? ` · ${t.cables} cabo(s)` : ''}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );

  const hint =
    tool === 'place'
      ? tagInfo
        ? `Toque na planta onde fica ${tagInfo.tag}.`
        : 'Escolha um equipamento na lista para posicionar.'
      : tool === 'tray'
        ? 'Toque nos pontos da eletrocalha existente (trechos ficam retos) e depois em Concluir.'
        : tool === 'erase'
          ? 'Toque numa eletrocalha desenhada para apagá-la.'
          : tool === 'detect'
            ? 'Toque em cima de uma eletrocalha desenhada na planta: todas da mesma cor serão encontradas.'
          : 'Toque num equipamento, num trecho ou escolha um cabo na lista.';

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: wide ? `Rotas · ${sheet.name}` : 'Rotas',
          headerRight: () => (
            <Pressable
              onPress={startAi}
              disabled={aiBusy || !uri}
              hitSlop={10}
              style={{ paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center' }}
            >
              {aiBusy ? <ActivityIndicator color="#fff" style={{ marginRight: 6 }} /> : null}
              <Text style={{ color: '#FDBA74', fontWeight: '800', fontSize: 15 }}>
                {aiBusy ? 'Analisando…' : wide ? '✦ Localizar com IA' : '✦ IA'}
              </Text>
            </Pressable>
          ),
        }}
      />

      {project.sheets.length > 1 ? (
        <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderColor: C.border, paddingVertical: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
            {project.sheets.map((x) => {
              const n = (project.equipment ?? []).filter((e) => e.sheetId === x.id && e.pos).length;
              return (
                <Chip
                  key={x.id}
                  label={`📄 ${x.name}${n ? ` (${n})` : ''}`}
                  active={x.id === sheet.id}
                  onPress={() => onSelectSheet(x.id)}
                />
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ flex: 1 }}>
          {uri ? (
            <PlanCanvas
              uri={uri}
              width={sheet.width}
              height={sheet.height}
              shapes={shapes}
              draft={draft.length ? { id: 'draft', type: 'linear', points: draft, color: '#475569', width: 4 } : null}
              onTap={onTap}
            />
          ) : (
            <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />
          )}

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
              <Text style={{ color: '#fff', fontWeight: '600' }}>{hint}</Text>
              <Text style={{ color: '#CBD5E1', fontSize: 12, marginTop: 2 }}>
                <Text style={{ color: '#FBBF24' }}>━ proposta</Text> · <Text style={{ color: '#CBD5E1' }}>━ existente</Text> ·{' '}
                <Text style={{ color: '#93C5FD' }}>━ cabo selecionado</Text>
              </Text>
              {!ppm ? (
                <Pressable onPress={() => router.push(`/takeoff/${project.id}?sheet=${sheet.id}`)}>
                  <Text style={{ color: '#FCD34D', fontSize: 12, marginTop: 2 }}>
                    ⚠ Planta sem escala — toque para calibrar e ter metros
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {draft.length ? (
            <View style={styles.floatBar}>
              <Text style={{ color: C.text, fontWeight: '800', flex: 1 }}>{draft.length} ponto(s)</Text>
              <Button title="Desfazer" small variant="ghost" onPress={() => setDraft((d) => d.slice(0, -1))} />
              <Button title="Cancelar" small variant="ghost" onPress={() => setDraft([])} />
              <Button title="Concluir" small onPress={finishTray} />
            </View>
          ) : tool === 'place' && tagInfo ? (
            <View style={styles.floatBar}>
              <Text style={{ color: C.text, fontWeight: '800', flex: 1 }} numberOfLines={1}>
                📍 {tagInfo.tag}
              </Text>
              <Button
                title="Pular"
                small
                variant="ghost"
                onPress={() => {
                  const rest = tags.filter((t) => !t.located);
                  const i = rest.findIndex((t) => t.key === tagInfo.key);
                  setSelTag(rest[(i + 1) % Math.max(rest.length, 1)]?.key ?? null);
                }}
              />
              <Button title="Fechar" small variant="ghost" onPress={() => setTool('select')} />
            </View>
          ) : route ? (
            <View style={styles.floatBar}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '800' }} numberOfLines={1}>
                  {route.cable.tag}: {route.cable.from} → {route.cable.to} · {routeLabel(route)}
                </Text>
                <Text style={[s.muted, { fontSize: 12 }]} numberOfLines={1}>
                  {[route.cable.type, route.cable.size].filter(Boolean).join(' ')}
                  {route.edges.length ? ` · ${route.edges.join(' › ')}` : ''}
                  {route.cable.length ? ` · schedule: ${qty(route.cable.length)} m` : ''}
                </Text>
              </View>
              <Button title="Fechar" small variant="ghost" onPress={() => setSelCable(null)} />
            </View>
          ) : edge ? (
            <View style={styles.floatBar}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '800' }}>
                  {edge.id} · {edge.kind === 'tray' ? 'existente' : 'proposta'} · {edge.cables.length} cabo(s)
                  {ppm ? ` · ${qty(edge.len / ppm)} m` : ''}
                </Text>
                <Text style={[s.muted, { fontSize: 12 }]} numberOfLines={2}>
                  {edge.cables.join(', ') || 'Nenhum cabo passa aqui.'}
                </Text>
              </View>
              <Button title="Fechar" small variant="ghost" onPress={() => setSelEdge(null)} />
            </View>
          ) : tagInfo && tool === 'select' ? (
            <View style={styles.floatBar}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '800' }} numberOfLines={1}>
                  {tagInfo.tag} · {cablesOfTag.length} cabo(s)
                </Text>
                <Text style={[s.muted, { fontSize: 12 }]} numberOfLines={1}>
                  {cablesOfTag.map((r) => r.cable.tag).join(', ')}
                </Text>
              </View>
              <Button title="Mover" small variant="ghost" onPress={() => setTool('place')} />
              <Button title="Fechar" small variant="ghost" onPress={() => setSelTag(null)} />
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
                overflow: 'hidden',
              }}
            >
              {list}
            </View>
          ) : null}
        </View>
        {wide ? <View style={{ width: 340, backgroundColor: '#fff', borderLeftWidth: 1, borderColor: C.border }}>{list}</View> : null}
      </View>

      <ScrollView
        horizontal
        style={{ flexGrow: 0, backgroundColor: C.navy }}
        contentContainerStyle={{ padding: 8, gap: 6, alignItems: 'center' }}
        showsHorizontalScrollIndicator={false}
      >
        <ToolBtn
          label="👆 Selecionar"
          active={tool === 'select'}
          onPress={() => {
            setTool('select');
            setDraft([]);
          }}
        />
        <ToolBtn
          label="📍 Posicionar"
          active={tool === 'place'}
          onPress={() => {
            setTool('place');
            setDraft([]);
            if (!tagInfo) setSelTag(tags.find((t) => !t.located)?.key ?? null);
          }}
        />
        <ToolBtn
          label="▭ Eletrocalha"
          active={tool === 'tray'}
          onPress={() => {
            setTool('tray');
            setSelCable(null);
            setSelEdge(null);
          }}
        />
        {canReadPixels ? (
          <ToolBtn
            label="🎨 Detectar calhas"
            active={tool === 'detect'}
            onPress={() => {
              setTool('detect');
              setDraft([]);
              setSelCable(null);
              setSelEdge(null);
            }}
          />
        ) : null}
        <ToolBtn
          label="⌫ Apagar calha"
          active={tool === 'erase'}
          onPress={() => {
            setTool('erase');
            setDraft([]);
          }}
        />
        <View style={{ width: 1, height: 24, backgroundColor: '#334E68', marginHorizontal: 4 }} />
        {!wide ? <ToolBtn label="☰ Lista" active={showList} onPress={() => setShowList((v) => !v)} /> : null}
      </ScrollView>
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
