import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { Button, C, Card, Field, confirm, notify, s } from '../components/ui';
import { DEFAULT_MODEL } from '../lib/ai';
import { useStore } from '../lib/store';
import { checkRepo } from '../lib/sync';

const NEW_REPO = 'https://github.com/new?name=takeoff-dados&visibility=private';
const NEW_TOKEN = 'https://github.com/settings/personal-access-tokens/new';
const goHome = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** Aceita "usuario/repo" ou a URL do repositório. */
const normRepo = (t: string) =>
  t
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '');

export default function SettingsScreen() {
  const { settings, saveSettings, resetSync } = useStore();
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model || DEFAULT_MODEL);
  const [repo, setRepo] = useState(settings.github?.repo ?? '');
  const [token, setToken] = useState(settings.github?.token ?? '');
  const [checking, setChecking] = useState(false);
  const connected = !!settings.github?.token;

  const connect = async () => {
    const cfg = { repo: normRepo(repo), token: token.trim() };
    if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo))
      return notify('Repositório inválido', 'Use o formato usuario/repositorio, por exemplo: joao/takeoff-dados.');
    if (!cfg.token) return notify('Falta o token', 'Cole o token criado no GitHub.');
    setChecking(true);
    try {
      const info = await checkRepo(cfg);
      if (settings.github?.repo !== info.full_name) resetSync();
      saveSettings({ ...settings, github: { ...cfg, repo: info.full_name } });
      setRepo(info.full_name);
      notify('Conectado ao GitHub', `Os projetos serão sincronizados com ${info.full_name}.`);
      goHome();
    } catch (e: any) {
      notify('Não foi possível conectar', e?.message ?? String(e));
    } finally {
      setChecking(false);
    }
  };

  const disconnect = async () => {
    if (
      !(await confirm(
        'Desconectar do GitHub?',
        'Os projetos continuam neste aparelho e no repositório; só para de sincronizar.',
        'Desconectar',
      ))
    )
      return;
    saveSettings({ ...settings, github: undefined });
    resetSync();
    setToken('');
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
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
            saveSettings({ ...settings, apiKey: apiKey.trim(), model: model.trim() || DEFAULT_MODEL });
            goHome();
          }}
        />
      </Card>

      <Card>
        <Text style={[s.h2, { marginBottom: 6 }]}>Sincronizar com o GitHub</Text>
        <Text style={[s.muted, { marginBottom: 12, lineHeight: 20 }]}>
          Guarda os projetos e as plantas num repositório privado seu, para usar no iPhone, no computador e no Android com os mesmos dados.
          Sincroniza ao abrir o app e alguns segundos depois de cada alteração.
        </Text>
        {connected ? (
          <View style={{ backgroundColor: '#ECFDF3', borderRadius: 10, padding: 12, marginBottom: 12 }}>
            <Text style={{ color: '#166534', fontWeight: '700' }}>✓ Conectado a {settings.github?.repo}</Text>
          </View>
        ) : (
          <View style={{ gap: 10, marginBottom: 14 }}>
            <Step n={1}>
              Crie um repositório <Text style={{ fontWeight: '800' }}>privado</Text> só para os dados (ex.: takeoff-dados).{' '}
              <Text style={link} onPress={() => Linking.openURL(NEW_REPO)}>
                Criar repositório →
              </Text>
            </Step>
            <Step n={2}>
              Crie um token do tipo <Text style={{ fontWeight: '800' }}>Fine-grained</Text>. Em Repository access escolha{' '}
              <Text style={{ fontWeight: '800' }}>Only select repositories</Text> e marque o repositório. Em Permissions, adicione{' '}
              <Text style={{ fontWeight: '800' }}>Contents: Read and write</Text>.{' '}
              <Text style={link} onPress={() => Linking.openURL(NEW_TOKEN)}>
                Criar token →
              </Text>
            </Step>
            <Step n={3}>Cole abaixo o repositório e o token. O token fica salvo só neste aparelho; repita o passo 3 em cada aparelho.</Step>
          </View>
        )}
        <Field
          label="Repositório (usuario/repositorio)"
          value={repo}
          onChangeText={setRepo}
          placeholder="seu-usuario/takeoff-dados"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Field
          label="Token do GitHub"
          value={token}
          onChangeText={setToken}
          placeholder="github_pat_..."
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button title={checking ? 'Verificando…' : connected ? 'Salvar alterações' : 'Conectar'} disabled={checking} onPress={connect} />
        {connected ? <Button title="Desconectar" variant="ghost" onPress={disconnect} style={{ marginTop: 8 }} /> : null}
      </Card>
    </ScrollView>
  );
}

const link = { color: C.primaryDark, fontWeight: '700' as const };

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          backgroundColor: C.navy,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 1,
        }}
      >
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{n}</Text>
      </View>
      <Text style={{ flex: 1, color: C.text, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}
