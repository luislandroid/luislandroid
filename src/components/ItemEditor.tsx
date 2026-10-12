import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { PALETTE, parseNum } from '../lib/format';
import type { Item, MeasureType } from '../lib/types';
import { Button, C, Chip, Field, s } from './ui';

const TYPES: { key: MeasureType; label: string }[] = [
  { key: 'area', label: 'Área (m²)' },
  { key: 'linear', label: 'Linear (m)' },
  { key: 'count', label: 'Contagem (un)' },
];

const fmt = (n: number | undefined) => (n ? String(n).replace('.', ',') : '');

export function ItemEditor({
  item,
  onSave,
  onDelete,
  onClose,
  lockType,
}: {
  item: Item;
  lockType?: boolean;
  onSave: (item: Item) => void;
  onDelete?: (item: Item) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Item>(item);
  const [price, setPrice] = useState(fmt(item.unitPrice));
  const [waste, setWaste] = useState(fmt(item.wastePct));
  const [height, setHeight] = useState(fmt(item.height));

  const set = (patch: Partial<Item>) => setDraft({ ...draft, ...patch });

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={[s.dialog, { maxHeight: '90%' }]}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={s.dialogTitle}>Item de orçamento</Text>
            <Field label="Nome" value={draft.name} onChangeText={(name) => set({ name })} />
            <Text style={s.label}>Tipo de medição</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {TYPES.map((t) => (
                <Chip key={t.key} label={t.label} active={draft.type === t.key} onPress={() => !lockType && set({ type: t.key })} />
              ))}
            </View>
            {lockType ? (
              <Text style={[s.muted, { marginTop: -6, marginBottom: 12, fontSize: 12 }]}>
                O tipo não pode mudar porque o item já tem medições.
              </Text>
            ) : null}
            <Field label="Preço unitário (R$)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0,00" />
            <Field label="Perda (%)" value={waste} onChangeText={setWaste} keyboardType="decimal-pad" placeholder="0" />
            {draft.type === 'linear' ? (
              <Field
                label="Altura (m) — opcional, converte em m²"
                value={height}
                onChangeText={setHeight}
                keyboardType="decimal-pad"
                placeholder="ex.: 2,80 para paredes"
              />
            ) : null}
            <Text style={s.label}>Cor</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
              {PALETTE.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => set({ color: c })}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    backgroundColor: c,
                    borderWidth: draft.color === c ? 3 : 0,
                    borderColor: C.navy,
                  }}
                />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {onDelete ? <Button title="Excluir" variant="danger" small onPress={() => onDelete(draft)} /> : null}
              <Button title="Cancelar" variant="ghost" small onPress={onClose} />
              <Button
                title="Salvar"
                small
                onPress={() =>
                  onSave({
                    ...draft,
                    name: draft.name.trim() || 'Item',
                    unitPrice: parseNum(price),
                    wastePct: parseNum(waste),
                    height: draft.type === 'linear' ? parseNum(height) || undefined : undefined,
                  })
                }
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
