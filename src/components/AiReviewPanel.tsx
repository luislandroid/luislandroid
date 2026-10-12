import { Pressable, ScrollView, Text, View } from 'react-native';
import { qty } from '../lib/format';
import { dist, polygonArea } from '../lib/geometry';
import type { Item, Point } from '../lib/types';
import { Button, C, Chip, s } from './ui';

export type AiReview = {
  scale: { p1: Point; p2: Point; meters: number; evidence: string; checked: boolean } | null;
  rooms: { name: string; points: Point[]; checked: boolean }[];
  counts: { category: string; points: Point[]; checked: boolean }[];
  notes: string;
  /** Item de área que vai receber os ambientes (null = criar "Piso (IA)"). */
  roomItemId: string | null;
};

function Check({ checked, label, detail, onPress }: { checked: boolean; label: string; detail?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 5,
          borderWidth: 2,
          borderColor: checked ? '#7C3AED' : C.border,
          backgroundColor: checked ? '#7C3AED' : '#fff',
          alignItems: 'center',
          justifyContent: 'center',
          marginRight: 10,
        }}
      >
        {checked ? <Text style={{ color: '#fff', fontSize: 12, fontWeight: '900' }}>✓</Text> : null}
      </View>
      <Text style={{ flex: 1, color: C.text }}>{label}</Text>
      {detail ? <Text style={{ color: C.muted }}>{detail}</Text> : null}
    </Pressable>
  );
}

export function AiReviewPanel({
  review,
  items,
  pixelsPerMeter,
  onChange,
  onApply,
  onCancel,
}: {
  review: AiReview;
  items: Item[];
  pixelsPerMeter?: number;
  onChange: (r: AiReview) => void;
  onApply: (r: AiReview) => void;
  onCancel: () => void;
}) {
  const ppm =
    review.scale?.checked && review.scale.meters > 0 ? dist(review.scale.p1, review.scale.p2) / review.scale.meters : pixelsPerMeter;
  const areaItems = items.filter((i) => i.type === 'area');
  const total = review.rooms.filter((r) => r.checked).reduce((acc, r) => acc + (ppm ? polygonArea(r.points) / ppm ** 2 : 0), 0);

  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        maxHeight: '60%',
        backgroundColor: '#fff',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        borderWidth: 1,
        borderColor: '#C4B5FD',
      }}
    >
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={[s.h2, { color: '#5B21B6' }]}>✦ Resultado do takeoff com IA</Text>
        {review.notes ? <Text style={[s.muted, { marginTop: 4 }]}>{review.notes}</Text> : null}

        {review.scale ? (
          <View style={{ marginTop: 12 }}>
            <Text style={s.label}>Escala</Text>
            <Check
              checked={review.scale.checked}
              label={`Usar cota de ${qty(review.scale.meters)} m para calibrar`}
              detail={review.scale.evidence}
              onPress={() => onChange({ ...review, scale: { ...review.scale!, checked: !review.scale!.checked } })}
            />
          </View>
        ) : null}

        <View style={{ marginTop: 12 }}>
          <Text style={s.label}>
            Ambientes ({review.rooms.length}) — total {ppm ? `${qty(total)} m²` : 'sem escala'}
          </Text>
          {areaItems.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
              {areaItems.map((i) => (
                <Chip
                  key={i.id}
                  label={`→ ${i.name}`}
                  color={i.color}
                  active={review.roomItemId === i.id}
                  onPress={() => onChange({ ...review, roomItemId: i.id })}
                />
              ))}
              <Chip label="→ Novo item 'Piso (IA)'" active={!review.roomItemId} onPress={() => onChange({ ...review, roomItemId: null })} />
            </ScrollView>
          ) : null}
          {review.rooms.map((r, idx) => (
            <Check
              key={idx}
              checked={r.checked}
              label={r.name}
              detail={ppm ? `${qty(polygonArea(r.points) / ppm ** 2)} m²` : undefined}
              onPress={() => onChange({ ...review, rooms: review.rooms.map((x, j) => (j === idx ? { ...x, checked: !x.checked } : x)) })}
            />
          ))}
          {review.rooms.length === 0 ? <Text style={s.muted}>Nenhum ambiente detectado.</Text> : null}
        </View>

        <View style={{ marginTop: 12 }}>
          <Text style={s.label}>Contagens</Text>
          {review.counts.map((c, idx) => (
            <Check
              key={idx}
              checked={c.checked}
              label={c.category}
              detail={`${c.points.length} un`}
              onPress={() => onChange({ ...review, counts: review.counts.map((x, j) => (j === idx ? { ...x, checked: !x.checked } : x)) })}
            />
          ))}
          {review.counts.length === 0 ? <Text style={s.muted}>Nenhum símbolo detectado.</Text> : null}
        </View>

        <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <Button title="Descartar" variant="ghost" small onPress={onCancel} />
          <Button title="Aplicar selecionados" small onPress={() => onApply(review)} style={{ backgroundColor: '#7C3AED' }} />
        </View>
      </ScrollView>
    </View>
  );
}
