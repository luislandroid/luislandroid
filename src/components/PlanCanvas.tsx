import { Image, Pressable, ScrollView, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Polyline, Text as SvgText } from 'react-native-svg';
import { centroid } from '../lib/geometry';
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

type Props = {
  uri: string;
  width: number;
  height: number;
  zoom: number;
  shapes: Shape[];
  draft?: Shape | null;
  calib?: Point[];
  onTap: (p: Point) => void;
};

/**
 * Planta com as medições desenhadas por cima. As coordenadas de tudo são pixels da imagem;
 * o SVG usa viewBox, então o zoom só muda o tamanho exibido.
 */
export function PlanCanvas({ uri, width, height, zoom, shapes, draft, calib = [], onTap }: Props) {
  const w = width * zoom;
  const h = height * zoom;
  const px = (n: number) => n / zoom; // n pixels de tela em unidades da imagem

  const handlePress = (e: GestureResponderEvent) => {
    const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number };
    const x = ne.locationX ?? ne.offsetX;
    const y = ne.locationY ?? ne.offsetY;
    if (x == null || y == null) return;
    onTap({ x: x / zoom, y: y / zoom });
  };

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

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} maximumZoomScale={1} bounces={false}>
      <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        <Pressable onPress={handlePress} style={{ width: w, height: h, backgroundColor: '#fff' }}>
          <View pointerEvents="none" style={{ width: w, height: h }}>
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
            </Svg>
          </View>
        </Pressable>
      </ScrollView>
    </ScrollView>
  );
}
