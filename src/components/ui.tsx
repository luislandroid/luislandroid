import { useState, type ReactNode } from 'react';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

export const C = {
  bg: '#F4F6F8',
  card: '#FFFFFF',
  text: '#16202A',
  muted: '#64748B',
  border: '#E2E8F0',
  primary: '#F25C05',
  primaryDark: '#C94A00',
  navy: '#0F2A43',
  danger: '#DC2626',
  ok: '#16A34A',
};

export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}

export function confirm(title: string, message = '', okLabel = 'Excluir'): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message ? `${title}\n\n${message}` : title));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
      { text: okLabel, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

type BtnProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  small?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: string;
};

export function Button({ title, onPress, variant = 'primary', small, disabled, style, icon }: BtnProps) {
  const bg = { primary: C.primary, secondary: C.navy, ghost: 'transparent', danger: C.danger }[variant];
  const fg = variant === 'ghost' ? C.navy : '#fff';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 },
        variant === 'ghost' && { borderWidth: 1, borderColor: C.border },
        style,
      ]}
    >
      <Text style={[s.btnText, small && { fontSize: 13 }, { color: fg }]}>
        {icon ? `${icon}  ` : ''}
        {title}
      </Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#94A3B8" {...props} style={[s.input, props.style]} />
    </View>
  );
}

export function Chip({ label, active, color, onPress }: { label: string; active?: boolean; color?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.navy, borderColor: C.navy }]}>
      {color ? <View style={[s.dot, { backgroundColor: color }]} /> : null}
      <Text style={[s.chipText, active && { color: '#fff' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

type PromptProps = {
  visible: boolean;
  title: string;
  message?: string;
  initial?: string;
  keyboardType?: TextInputProps['keyboardType'];
  onSubmit: (text: string) => void;
  onCancel: () => void;
};

/** Prompt de texto que funciona no Android, iOS e web. */
export function PromptModal(props: PromptProps) {
  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onCancel}>
      {props.visible ? <PromptBody {...props} /> : null}
    </Modal>
  );
}

function PromptBody({ title, message, initial = '', keyboardType, onSubmit, onCancel }: PromptProps) {
  const [text, setText] = useState(initial);
  return (
    <View style={s.backdrop}>
      <View style={s.dialog}>
        <Text style={s.dialogTitle}>{title}</Text>
        {message ? <Text style={{ color: C.muted, marginBottom: 12 }}>{message}</Text> : null}
        <TextInput
          autoFocus
          value={text}
          onChangeText={setText}
          keyboardType={keyboardType}
          onSubmitEditing={() => onSubmit(text)}
          style={s.input}
        />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <Button title="Cancelar" variant="ghost" small onPress={onCancel} />
          <Button title="OK" small onPress={() => onSubmit(text)} />
        </View>
      </View>
    </View>
  );
}

export const s = StyleSheet.create({
  btn: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnText: { fontWeight: '700', fontSize: 15 },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  label: { fontSize: 12, fontWeight: '700', color: C.muted, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: '#fff',
    color: C.text,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: '#fff',
    marginRight: 8,
    maxWidth: 240,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: C.text },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { backgroundColor: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 420 },
  dialogTitle: { fontSize: 18, fontWeight: '800', color: C.text, marginBottom: 8 },
  h1: { fontSize: 24, fontWeight: '800', color: C.text },
  h2: { fontSize: 17, fontWeight: '800', color: C.text },
  muted: { color: C.muted },
});
