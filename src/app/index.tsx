import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Button, C, Card, PromptModal, confirm, s } from '../components/ui';
import { money } from '../lib/format';
import { summarize } from '../lib/geometry';
import { useStore } from '../lib/store';

export default function Projects() {
  const { projects, createProject, deleteProject, settings } = useStore();
  const [creating, setCreating] = useState(false);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: 'TakeOff AI',
          headerRight: () => (
            <Pressable onPress={() => router.push('/settings')} hitSlop={12} style={{ paddingHorizontal: 8 }}>
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>⚙︎ Ajustes</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={projects}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 16, gap: 12, maxWidth: 900, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={
          <View style={{ marginBottom: 8 }}>
            <View style={{ backgroundColor: C.navy, borderRadius: 16, padding: 20, marginBottom: 16 }}>
              <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>Quantitativos em minutos</Text>
              <Text style={{ color: '#CBD5E1', marginTop: 6, lineHeight: 20 }}>
                Importe a planta, calibre a escala e meça áreas, comprimentos e contagens. A IA detecta ambientes e símbolos automaticamente
                e o orçamento sai pronto.
              </Text>
              <Button title="Novo projeto" icon="＋" onPress={() => setCreating(true)} style={{ marginTop: 16, alignSelf: 'flex-start' }} />
            </View>
            {!settings.apiKey ? (
              <Pressable onPress={() => router.push('/settings')}>
                <Card style={{ borderColor: C.primary, backgroundColor: '#FFF4EC', marginBottom: 8 }}>
                  <Text style={{ fontWeight: '700', color: C.primaryDark }}>Ative o takeoff com IA</Text>
                  <Text style={[s.muted, { marginTop: 4 }]}>Toque aqui para cadastrar sua chave da API da Anthropic.</Text>
                </Card>
              </Pressable>
            ) : null}
            <Text style={s.h2}>Projetos</Text>
          </View>
        }
        ListEmptyComponent={<Text style={[s.muted, { textAlign: 'center', marginTop: 24 }]}>Nenhum projeto ainda.</Text>}
        renderItem={({ item: p }) => {
          const { total } = summarize(p);
          return (
            <Pressable onPress={() => router.push(`/project/${p.id}`)}>
              <Card style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: C.text }}>{p.name}</Text>
                  <Text style={[s.muted, { marginTop: 2 }]}>
                    {p.client ? `${p.client} · ` : ''}
                    {p.sheets.length} planta(s) · {p.measurements.length} medição(ões)
                  </Text>
                  <Text style={{ marginTop: 6, fontWeight: '800', color: C.primary }}>{money(total)}</Text>
                </View>
                <Pressable
                  hitSlop={10}
                  onPress={async () => {
                    if (await confirm(`Excluir "${p.name}"?`, 'As plantas e medições serão apagadas.')) deleteProject(p.id);
                  }}
                >
                  <Text style={{ color: C.danger, fontWeight: '700' }}>Excluir</Text>
                </Pressable>
              </Card>
            </Pressable>
          );
        }}
      />
      <PromptModal
        visible={creating}
        title="Novo projeto"
        message="Nome da obra"
        onCancel={() => setCreating(false)}
        onSubmit={(name) => {
          setCreating(false);
          const p = createProject(name);
          router.push(`/project/${p.id}`);
        }}
      />
    </View>
  );
}
