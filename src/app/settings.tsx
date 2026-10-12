import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { Button, Card, Field, s } from '../components/ui';
import { DEFAULT_MODEL } from '../lib/ai';
import { useStore } from '../lib/store';

export default function SettingsScreen() {
  const { settings, saveSettings } = useStore();
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model || DEFAULT_MODEL);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      <Stack.Screen options={{ title: 'Ajustes' }} />
      <Card>
        <Text style={[s.h2, { marginBottom: 6 }]}>Takeoff com IA</Text>
        <Text style={[s.muted, { marginBottom: 16, lineHeight: 20 }]}>
          A detecção automática de ambientes, escala e símbolos usa o Claude (Anthropic). Crie uma chave em console.anthropic.com. A chave
          fica salva só neste aparelho/navegador.
        </Text>
        <Field
          label="Chave da API Anthropic"
          value={apiKey}
          onChangeText={setApiKey}
          placeholder="sk-ant-..."
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Field label="Modelo" value={model} onChangeText={setModel} autoCapitalize="none" autoCorrect={false} />
        <Button
          title="Salvar"
          onPress={() => {
            saveSettings({ apiKey: apiKey.trim(), model: model.trim() || DEFAULT_MODEL });
            router.back();
          }}
        />
      </Card>
    </ScrollView>
  );
}
