import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Button, C, Card, PromptModal, confirm, notify, s } from '../components/ui';
import { backupFileName, buildBackup, parseBackup, restoreBackup } from '../lib/backup';
import { pickBackupFile, saveBackupFile } from '../lib/backupIO';
import { money } from '../lib/format';
import { summarize } from '../lib/geometry';
import { useStore, type SyncStatus } from '../lib/store';
import type { Project } from '../lib/types';

export default function Projects() {
  const { projects, createProject, deleteProject, addProjects, settings, sync, syncNow } = useStore();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const exportBackup = async (list: Project[]) => {
    if (!list.length) return notify('Nada para exportar', 'Crie um projeto primeiro.');
    setBusy(true);
    try {
      const backup = await buildBackup(list);
      await saveBackupFile(backupFileName(list), JSON.stringify(backup));
    } catch (e: any) {
      notify('Não foi possível exportar', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const importBackup = async () => {
    try {
      const text = await pickBackupFile();
      if (!text) return;
      setBusy(true);
      const restored = await restoreBackup(parseBackup(text), new Set(projects.map((p) => p.id)));
      addProjects(restored);
      const copies = restored.filter((p) => p.name.endsWith('(restaurado)')).length;
      notify(
        `${restored.length} projeto(s) restaurado(s)`,
        copies ? `${copies} já existia(m) neste aparelho e entrou(aram) como cópia "(restaurado)". Nada foi sobrescrito.` : undefined,
      );
    } catch (e: any) {
      notify('Não foi possível restaurar', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={[s.h2, { flex: 1 }]}>Projetos</Text>
              <Button small variant="ghost" icon="⬇" title="Backup" disabled={busy} onPress={() => exportBackup(projects)} />
              <Button small variant="ghost" icon="⬆" title="Restaurar" disabled={busy} onPress={importBackup} />
            </View>
            {settings.github?.token ? (
              <SyncBar repo={settings.github.repo} status={sync} onSync={syncNow} />
            ) : (
              <Text style={[s.muted, { fontSize: 12, marginTop: 4 }]}>
                Os projetos ficam salvos só neste aparelho. Faça backup ou{' '}
                <Text style={{ color: C.primaryDark, fontWeight: '700' }} onPress={() => router.push('/settings')}>
                  sincronize com o GitHub
                </Text>{' '}
                para usar em outros aparelhos.
              </Text>
            )}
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
                <Pressable hitSlop={10} disabled={busy} onPress={() => exportBackup([p])} style={{ marginRight: 16 }}>
                  <Text style={{ color: C.navy, fontWeight: '700' }}>Exportar</Text>
                </Pressable>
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

function ago(ts: number) {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `há ${h} h` : new Date(ts).toLocaleDateString('pt-BR');
}

function SyncBar({ repo, status, onSync }: { repo: string; status: SyncStatus; onSync: () => void }) {
  const line = status.running
    ? status.message
    : status.error
      ? 'Erro ao sincronizar'
      : status.pending
        ? 'Alterações aguardando envio…'
        : status.lastSync
          ? `${status.message ? status.message + ' · ' : ''}sincronizado ${ago(status.lastSync)}`
          : 'Ainda não sincronizado';
  return (
    <Card style={{ marginTop: 8, padding: 12, borderColor: status.error ? C.danger : C.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '700', color: C.text }} numberOfLines={1}>
            ☁︎ GitHub · {repo}
          </Text>
          <Text style={[s.muted, { fontSize: 12, marginTop: 2 }]} numberOfLines={2}>
            {line}
          </Text>
        </View>
        <Button
          small
          variant="ghost"
          icon="⟳"
          title={status.running ? 'Aguarde' : 'Sincronizar'}
          disabled={status.running}
          onPress={onSync}
        />
      </View>
      {status.error ? <Text style={{ color: C.danger, fontSize: 12, marginTop: 8 }}>{status.error}</Text> : null}
    </Card>
  );
}
