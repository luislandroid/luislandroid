import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, PanResponder, Platform, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Polyline, Text as SvgText } from 'react-native-svg';
import { centroid, dist } from '../lib/geometry';
import type { MeasureType, Point } from '../lib/types';

export type Shape = {
  id: string;
  type: MeasureType;
  points: Point[];
  color: string;
  label?: string;
  selected?: boolean;
  dashed?: boolean;
  /** Espessura da linha em pixels de tela (padrão 2,5; 4 se selecionada). */
  width?: number;
  /** Desloca o rótulo (pixels de tela) — ex.: TAG acima do símbolo. */
  labelDy?: number;
};

/** Pontos que o usuário pode arrastar (desenho em andamento ou medição selecionada). */
export type Editable = {
  points: Point[];
  color: string;
  /** Polígono fechado: também há um ponto médio entre o último e o primeiro vértice. */
  closed: boolean;
  /** Mostra os pontos médios que, arrastados ou tocados, inserem um vértice novo. */
  insertable?: boolean;
  selectedVertex?: number | null;
  /** Chamado uma vez antes de cada alteração (para o desfazer). */
  onStart?: () => void;
  onChange: (points: Point[]) => void;
  /** Toque num vértice, sem arrastar. */
  onVertexTap?: (index: number) => void;
};

type Props = {
  uri: string;
  width: number;
  height: number;
  shapes: Shape[];
  draft?: Shape | null;
  calib?: Point[];
  editable?: Editable | null;
  /** Toque na planta, em pixels da imagem. `zoom` = pixels de tela por pixel da imagem. */
  onTap: (p: Point, zoom: number) => void;
};

type View2D = { zoom: number; tx: number; ty: number };
type Mode = 'idle' | 'pending' | 'pan' | 'pinch' | 'drag';

const TAP_SLOP = 8; // px de tela que ainda contam como toque
const HANDLE_HIT = 22; // raio de toque das alças, em px de tela
const MAX_ZOOM_FACTOR = 20; // zoom máximo relativo a "ajustar à tela"

/**
 * Planta com as medições desenhadas por cima. Um dedo arrasta (ou toca para medir),
 * dois dedos dão zoom em pinça; na web, a roda do mouse dá zoom. As coordenadas de tudo
 * são pixels da imagem; o SVG usa viewBox, então o zoom só muda o tamanho exibido.
 */
export function PlanCanvas({ uri, width, height, shapes, draft, calib = [], editable, onTap }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View2D | null>(null);
  const hostRef = useRef<View>(null);

  const fit = box.w ? Math.min(box.w / width, box.h / height) : 0;

  // Ajusta à tela na primeira medida do container.
  const fitView = (b = box): View2D => {
    const z = Math.min(b.w / width, b.h / height);
    return { zoom: z, tx: (b.w - width * z) / 2, ty: (b.h - height * z) / 2 };
  };

  const clampView = (v: View2D): View2D => {
    const zoom = Math.min(Math.max(v.zoom, fit * 0.5), fit * MAX_ZOOM_FACTOR);
    const w = width * zoom;
    const h = height * zoom;
    // Mantém pelo menos metade da tela ocupada pela planta.
    const tx = Math.min(Math.max(v.tx, box.w / 2 - w), box.w / 2);
    const ty = Math.min(Math.max(v.ty, box.h / 2 - h), box.h / 2);
    return { zoom, tx, ty };
  };

  /** Zoom mantendo fixo o ponto de tela (sx, sy). */
  const zoomAt = (v: View2D, factor: number, sx: number, sy: number): View2D => {
    const ix = (sx - v.tx) / v.zoom;
    const iy = (sy - v.ty) / v.zoom;
    const zoom = Math.min(Math.max(v.zoom * factor, fit * 0.5), fit * MAX_ZOOM_FACTOR);
    return clampView({ zoom, tx: sx - ix * zoom, ty: sy - iy * zoom });
  };

  // Estado mais recente para o PanResponder, que é criado uma vez só.
  const live = useRef({ view, editable, onTap, box, clampView, zoomAt });
  useLayoutEffect(() => {
    live.current = { view, editable, onTap, box, clampView, zoomAt };
  });

  const g = useRef({
    mode: 'idle' as Mode,
    origin: { x: 0, y: 0 },
    startTouches: [] as Point[],
    startView: null as View2D | null,
    startDist: 1,
    startMid: { x: 0, y: 0 },
    vertex: -1,
    moved: false,
  });

  const touchesOf = (e: GestureResponderEvent): Point[] => {
    const ne = e.nativeEvent;
    const list = ne.touches && ne.touches.length ? ne.touches : [ne];
    return list.map((t) => ({ x: t.pageX - g.current.origin.x, y: t.pageY - g.current.origin.y }));
  };

  const toImage = (p: Point, v: View2D): Point => ({ x: (p.x - v.tx) / v.zoom, y: (p.y - v.ty) / v.zoom });
  const toScreen = (p: Point, v: View2D): Point => ({ x: p.x * v.zoom + v.tx, y: p.y * v.zoom + v.ty });
  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  /** Pontos médios de cada segmento (índice = posição onde o novo vértice entra). */
  const midpoints = (ed: Editable) => {
    const out: { at: number; p: Point }[] = [];
    const n = ed.points.length;
    for (let i = 1; i < n; i++) out.push({ at: i, p: mid(ed.points[i - 1], ed.points[i]) });
    if (ed.closed && n >= 3) out.push({ at: n, p: mid(ed.points[n - 1], ed.points[0]) });
    return out;
  };

  const startPinch = (touches: Point[]) => {
    const s = g.current;
    s.mode = 'pinch';
    s.startView = live.current.view;
    s.startDist = Math.max(1, dist(touches[0], touches[1]));
    s.startMid = mid(touches[0], touches[1]);
  };

  const startPan = (touch: Point) => {
    const s = g.current;
    s.mode = 'pan';
    s.startView = live.current.view;
    s.startTouches = [touch];
  };

  // Os handlers só leem os refs durante o gesto, nunca na renderização (padrão do PanResponder).
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const s = g.current;
        const ne = e.nativeEvent;
        // Origem da tela do canvas: o alvo é sempre o próprio container (filhos com pointerEvents="none").
        s.origin = { x: ne.pageX - ne.locationX, y: ne.pageY - ne.locationY };
        const touches = touchesOf(e);
        const { view: v, editable: ed } = live.current;
        s.startTouches = touches;
        s.startView = v;
        s.moved = false;
        s.vertex = -1;
        if (!v) return;
        if (touches.length >= 2) return startPinch(touches);
        s.mode = 'pending';
        if (!ed) return;
        // Alças: vértices primeiro, depois pontos médios.
        const t = touches[0];
        let best = -1;
        let bestD = HANDLE_HIT;
        ed.points.forEach((p, i) => {
          const d = dist(toScreen(p, v), t);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        });
        if (best >= 0) {
          s.mode = 'drag';
          s.vertex = best;
          return;
        }
        if (!ed.insertable) return;
        const m = midpoints(ed).find((mp) => dist(toScreen(mp.p, v), t) < HANDLE_HIT);
        if (m) {
          ed.onStart?.();
          ed.onChange([...ed.points.slice(0, m.at), m.p, ...ed.points.slice(m.at)]);
          s.mode = 'drag';
          s.vertex = m.at;
          s.moved = true; // já alterou: não é "toque no vértice"
        }
      },
      onPanResponderMove: (e) => {
        const s = g.current;
        const touches = touchesOf(e);
        const { view: v, editable: ed, clampView: clamp } = live.current;
        if (!v || !s.startView) return;

        if (touches.length >= 2 && s.mode !== 'drag') {
          if (s.mode !== 'pinch') startPinch(touches);
          const sv = s.startView!;
          const m = mid(touches[0], touches[1]);
          const factor = dist(touches[0], touches[1]) / s.startDist;
          // Ponto da imagem que estava sob o centro da pinça continua sob os dedos.
          const ix = (s.startMid.x - sv.tx) / sv.zoom;
          const iy = (s.startMid.y - sv.ty) / sv.zoom;
          const z = clamp({ zoom: sv.zoom * factor, tx: 0, ty: 0 }).zoom;
          setView(clamp({ zoom: z, tx: m.x - ix * z, ty: m.y - iy * z }));
          return;
        }

        const t = touches[0];
        if (s.mode === 'pinch') return startPan(t); // levantou um dedo: continua arrastando
        const moved = dist(t, s.startTouches[0]) > TAP_SLOP;

        if (s.mode === 'drag' && ed) {
          if (!moved && !s.moved) return;
          if (!s.moved) ed.onStart?.();
          s.moved = true;
          const pts = ed.points.slice();
          pts[s.vertex] = toImage(t, v);
          ed.onChange(pts);
          return;
        }
        if (s.mode === 'pending' && moved) startPan(s.startTouches[0]);
        if (s.mode === 'pan') {
          const sv = s.startView!;
          setView(clamp({ zoom: sv.zoom, tx: sv.tx + t.x - s.startTouches[0].x, ty: sv.ty + t.y - s.startTouches[0].y }));
        }
      },
      onPanResponderRelease: () => {
        const s = g.current;
        const { view: v, editable: ed, onTap: tap } = live.current;
        if (v && s.mode === 'pending') tap(toImage(s.startTouches[0], v), v.zoom);
        if (s.mode === 'drag' && !s.moved) ed?.onVertexTap?.(s.vertex);
        s.mode = 'idle';
      },
      onPanResponderTerminate: () => {
        g.current.mode = 'idle';
      },
    }),
  );

  // Web: roda do mouse dá zoom no cursor, e o navegador não deve dar zoom/rolar a página.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = hostRef.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    node.style.touchAction = 'none';
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const { view: v, zoomAt: za } = live.current;
      if (!v) return;
      const r = node.getBoundingClientRect();
      const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
      setView(za(v, Math.exp(-delta * 0.0015), ev.clientX - r.left, ev.clientY - r.top));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  const zoomButton = (factor: number) => {
    if (view) setView(zoomAt(view, factor, box.w / 2, box.h / 2));
  };

  const zoom = view?.zoom ?? 1;
  const px = (n: number) => n / zoom; // n pixels de tela em unidades da imagem

  const renderShape = (sh: Shape, isDraft = false) => {
    const stroke = sh.color;
    const sw = px(sh.width ?? (sh.selected ? 4 : 2.5));
    const dash = sh.dashed || isDraft ? `${px(8)},${px(5)}` : undefined;
    const pts = sh.points.map((p) => `${p.x},${p.y}`).join(' ');
    const handles = (isDraft || sh.selected) && sh.type !== 'count';
    return (
      <G key={sh.id}>
        {sh.type === 'area' && sh.points.length >= 3 ? (
          <Polygon
            points={pts}
            fill={stroke}
            fillOpacity={sh.selected ? 0.4 : 0.22}
            stroke={stroke}
            strokeWidth={sw}
            strokeDasharray={dash}
          />
        ) : null}
        {(sh.type === 'linear' || (sh.type === 'area' && sh.points.length < 3)) && sh.points.length >= 2 ? (
          <Polyline
            points={pts}
            fill="none"
            stroke={stroke}
            strokeWidth={sw}
            strokeDasharray={dash}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {sh.type === 'count'
          ? sh.points.map((p, i) => (
              <G key={i}>
                <Circle cx={p.x} cy={p.y} r={px(sh.selected ? 11 : 8)} fill={stroke} fillOpacity={0.85} stroke="#fff" strokeWidth={px(2)} />
              </G>
            ))
          : null}
        {handles
          ? sh.points.map((p, i) => <Circle key={`h${i}`} cx={p.x} cy={p.y} r={px(4)} fill="#fff" stroke={stroke} strokeWidth={px(2)} />)
          : null}
        {sh.label && sh.points.length
          ? [true, false].map((halo) => (
              <SvgText
                key={halo ? 'halo' : 'text'}
                x={centroid(sh.points).x}
                y={centroid(sh.points).y + px(sh.labelDy ?? 0)}
                fontSize={px(13)}
                fontWeight="bold"
                fontFamily="Arial, Helvetica, sans-serif"
                fill={halo ? '#fff' : '#0F2A43'}
                stroke={halo ? '#fff' : 'none'}
                strokeWidth={halo ? px(4) : 0}
                textAnchor="middle"
              >
                {sh.label}
              </SvgText>
            ))
          : null}
      </G>
    );
  };

  const renderEditable = (ed: Editable) => (
    <G>
      {ed.insertable
        ? midpoints(ed).map((m) => (
            <Circle
              key={`m${m.at}`}
              cx={m.p.x}
              cy={m.p.y}
              r={px(6)}
              fill="#fff"
              fillOpacity={0.85}
              stroke={ed.color}
              strokeWidth={px(1.5)}
              strokeDasharray={`${px(2)},${px(2)}`}
            />
          ))
        : null}
      {ed.points.map((p, i) => (
        <Circle
          key={`v${i}`}
          cx={p.x}
          cy={p.y}
          r={px(i === ed.selectedVertex ? 10 : 8)}
          fill={i === ed.selectedVertex ? ed.color : '#fff'}
          stroke={ed.color}
          strokeWidth={px(3)}
        />
      ))}
    </G>
  );

  const w = width * zoom;
  const h = height * zoom;

  return (
    <View style={{ flex: 1 }}>
      <View
        ref={hostRef}
        style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden', backgroundColor: '#E5E7EB' }}
        onLayout={(e) => {
          const b = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
          setBox(b);
          if (!view && b.w && b.h) setView(fitView(b));
        }}
        {...responder.panHandlers}
      >
        {view ? (
          <View
            pointerEvents="none"
            style={{ position: 'absolute', left: view.tx, top: view.ty, width: w, height: h, backgroundColor: '#fff' }}
          >
            <Image source={{ uri }} style={{ position: 'absolute', width: w, height: h }} resizeMode="stretch" />
            <Svg width={w} height={h} viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute' }}>
              {shapes.map((sh) => renderShape(sh))}
              {draft ? renderShape(draft, true) : null}
              {calib.length ? (
                <G>
                  {calib.length === 2 ? (
                    <Line x1={calib[0].x} y1={calib[0].y} x2={calib[1].x} y2={calib[1].y} stroke="#F25C05" strokeWidth={px(3)} />
                  ) : null}
                  {calib.map((p, i) => (
                    <Circle key={i} cx={p.x} cy={p.y} r={px(6)} fill="#F25C05" stroke="#fff" strokeWidth={px(2)} />
                  ))}
                </G>
              ) : null}
              {editable ? renderEditable(editable) : null}
            </Svg>
          </View>
        ) : null}
      </View>

      {/* Zoom: fora da área de gestos, para o toque não virar arraste da planta. */}
      <View style={{ position: 'absolute', right: 8, top: 84, gap: 6 }}>
        <ZoomBtn label="＋" onPress={() => zoomButton(1.5)} />
        <ZoomBtn label="－" onPress={() => zoomButton(1 / 1.5)} />
        <ZoomBtn label="⤢" onPress={() => setView(fitView())} />
      </View>
    </View>
  );
}

function ZoomBtn({ label, onPress }: { label: string; onPress: () => void }) {
  // Responder direto (não Pressable): na web o "click" pode não vir logo após um arraste na planta.
  return (
    <View
      accessibilityRole="button"
      accessibilityLabel={label}
      onStartShouldSetResponder={() => true}
      onResponderGrant={onPress}
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: 'rgba(15,42,67,0.9)',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }}>{label}</Text>
    </View>
  );
}
