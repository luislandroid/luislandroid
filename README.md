# TakeOff AI

App de **levantamento de quantitativos (takeoff) de obras com IA**, no estilo do Togal.AI e do Takeoff Boost.
Um único código em Expo / React Native roda no **Android**, no **iOS** e na **web**.

## O que o app faz

- **Projetos (obras)** com cliente, endereço e BDI.
- **Plantas**: importa imagens (PNG/JPG, prints ou fotos pela câmera). Na web também importa **PDF** com várias páginas, e cada página vira uma planta.
- **Calibração de escala**: toque nas duas pontas de uma cota conhecida e informe a medida em metros.
- **Medições sobre a planta**:
  - **Área** (m²): polígono pelos cantos do ambiente (piso, forro, contrapiso…)
  - **Linear** (m): polilinha (rodapé, tubulação…). Se informar uma altura, converte em m² (paredes, pintura).
  - **Contagem** (un): um toque por símbolo (portas, tomadas, pontos de luz…)
- **✦ Takeoff com IA**: o Claude (Anthropic) analisa a planta e devolve:
  - a escala, a partir de uma cota legível;
  - os ambientes, com nome e polígono;
  - a contagem de símbolos por categoria.

  Você revisa o resultado sobreposto à planta (em roxo), escolhe o que aplicar e ele vira medição normal, que pode ser editada.
- **Itens de orçamento** com preço unitário, % de perda e cor.
- **Orçamento**: quantidades × preço, custo direto, BDI e total. Exporta em **PDF** e em **planilha CSV** (abre no Excel).
- **Cabos e rotas de eletrocalha** (aba **Cabos** do projeto):
  - lê o **cable schedule** em Excel (.xlsx/.xls/.ods), CSV ou PDF. As colunas de TAG, origem (From/De), destino (To/Para), tipo, seção e comprimento são reconhecidas sozinhas, em português ou inglês, e dá para corrigir antes de importar;
  - lê o **PDF da planta** e localiza cada equipamento pelo TAG escrito no desenho (inclusive textos girados e TAGs quebrados em dois pedaços). Quando o mesmo TAG aparece várias vezes, fica o rótulo junto ao símbolo, e não a lista do carimbo. Em PDF escaneado, o **✦ Localizar com IA** acha os equipamentos e as eletrocalhas desenhadas. Também dá para posicionar manualmente;
  - **detecta as eletrocalhas desenhadas na planta pela cor** (web): com **🎨 Detectar calhas**, toque em cima de um leito e todos os trechos da mesma cor viram eletrocalhas existentes, só com trechos horizontais e verticais. Grupos pequenos e soltos da mesma cor, como logos no carimbo, são ignorados;
  - **gera as rotas**: os cabos seguem eletrocalhas ortogonais (só trechos horizontais e verticais). Se a planta já tem eletrocalhas, desenhadas por você ou detectadas pela IA, elas são usadas. Onde não há essa informação, o app propõe um tronco principal na direção em que os equipamentos se espalham, com derivações até cada um (árvore de Steiner retilínea). Assim os cabos compartilham os mesmos leitos, como um projetista lançaria;
  - mostra a ocupação de cada trecho (quantos cabos e quais), o comprimento estimado de cada cabo (com folga % e descida em cada ponta), exporta tudo em **CSV** e lança as eletrocalhas usadas no orçamento.
  - Arquivos de exemplo para testar: `public/exemplos/` (também aparecem como links na aba Cabos).
- Os dados ficam salvos no próprio aparelho (AsyncStorage, mais arquivos no celular ou IndexedDB na web).

## Usar no iPhone/Android pela web

A versão web é publicada automaticamente no GitHub Pages a cada push:
**https://luislandroid.github.io/luislandroid/**

No iPhone, abra o link no Safari e toque em **Compartilhar → Adicionar à Tela de Início**. O app ganha ícone e abre em tela cheia.
No Android, abra no Chrome e use o menu **⋮ → Adicionar à tela inicial**.

## Backup dos projetos

Os projetos ficam salvos só no aparelho (no navegador, no IndexedDB/localStorage). Na tela inicial:

- **⬇ Backup** gera um arquivo `.json` com todos os projetos e as imagens das plantas. No iPhone abre a folha de compartilhar
  (Salvar em Arquivos, AirDrop, WhatsApp, e-mail…); no computador, baixa o arquivo.
- **Exportar** (em cada projeto) gera o mesmo arquivo só com aquele projeto — bom para mandar a um colega.
- **⬆ Restaurar** lê um arquivo de backup e adiciona os projetos. Nada é sobrescrito: se o projeto já existir no aparelho,
  entra como cópia "(restaurado)".

Dica: se você usa o app pela tela de início do iPhone, faça backup de vez em quando — apagar os dados do Safari apaga os projetos.

## Sincronizar com o GitHub

Em **Ajustes → Sincronizar com o GitHub**, os projetos e plantas passam a ser guardados num repositório **privado** seu,
e ficam iguais no iPhone, no computador e no Android.

1. Crie um repositório privado só para os dados (ex.: `takeoff-dados`). O app recusa repositórios públicos.
2. Crie um token *Fine-grained* em GitHub → Settings → Developer settings → Personal access tokens:
   *Only select repositories* → o repositório acima; *Permissions* → **Contents: Read and write**.
3. No app, cole `usuario/repositorio` e o token, e toque em **Conectar**. Repita em cada aparelho.

Como funciona:

- Sincroniza ao abrir o app, ~15 s depois de cada alteração e no botão **⟳ Sincronizar** da tela inicial.
- No repositório: `projects/<id>.json` (um arquivo por projeto) e `images/<id>.jpg` (plantas). Cada envio é um commit,
  então o histórico do GitHub guarda as versões antigas.
- Só vai e vem o que mudou. Projeto apagado num aparelho é apagado nos outros.
- **Conflito** (o mesmo projeto editado em dois aparelhos antes de sincronizar): nada se perde — a versão do GitHub fica
  com o nome original e a deste aparelho vira uma cópia "(cópia deste aparelho)".
- O token fica salvo só no aparelho. Para revogar, apague-o no GitHub.

## Como rodar

```bash
npm install
npm run web        # abre no navegador
npm run android    # Expo Go / emulador Android
npm run ios        # Expo Go / simulador iOS
```

Para gerar o site estático: `npm run build:web` (a saída fica em `dist/`).
Para gerar os instaladores (APK/AAB e IPA) na nuvem, use o EAS: `npx eas-cli@latest build -p android` / `-p ios`.

### IA

Em **Ajustes**, cole uma chave da API da Anthropic (crie em console.anthropic.com). O modelo padrão é `claude-opus-5-5`.
A chave fica guardada só no aparelho, e o app chama a API direto do cliente.
Isso serve para uso pessoal ou de uma equipe pequena. Para publicar para o público, coloque um backend próprio entre o app e a API, para não expor a chave.

## Estrutura

```
src/app/                 telas (Expo Router)
  index.tsx              lista de projetos
  settings.tsx           chave da API / modelo
  project/[id].tsx       abas Plantas · Itens · Orçamento
  takeoff/[projectId].tsx  tela de medição sobre a planta
  routing/[projectId].tsx  rotas de cabos sobre a planta
src/components/          PlanCanvas (planta + SVG), revisão da IA, editor de item, UI
src/lib/                 tipos, geometria, store, IA, importação, relatórios
  schedule.ts            leitura do cable schedule e localização de TAGs no texto do PDF
  routing.ts             rede de eletrocalhas e roteamento dos cabos
  cableImport.web.ts     abre Excel/CSV/PDF no navegador
```

## Uso rápido

1. Crie um projeto e importe a planta.
2. Abra a planta e, em **📐 Escala**, toque nas pontas de uma cota e digite a medida.
3. Escolha um item no topo e toque na planta para medir. Ou toque em **✦ Takeoff IA**.
4. Veja o total na aba **Orçamento** e exporte em PDF ou CSV.

### Gestos na planta

- **Um dedo arrasta** a planta; **dois dedos** dão zoom em pinça. Na web, a roda do mouse dá zoom. Os botões ＋ － ⤢ ficam à direita.
- Ao desenhar uma área, **toque no primeiro ponto** para fechar o polígono. Os pontos do desenho podem ser arrastados antes de concluir.
- Em **👆 Selecionar**, toque numa medição para editá-la:
  - arraste os vértices para ajustar;
  - arraste ou toque nos pontos ◌ do meio dos lados para criar um vértice;
  - toque num vértice e use **Remover ponto**;
  - use **Nome** para dar um nome à medição e **Trocar item** para movê-la para outro item do mesmo tipo.
- **↶ Desfazer** volta a última medição criada, editada ou excluída.

### Rotas de cabos

1. Na aba **Cabos**, importe o cable schedule (Excel, CSV ou PDF) e confira as colunas.
2. Clique em **Ler equipamentos do PDF** e escolha o PDF da planta. As páginas com equipamentos viram plantas.
3. Calibre a escala da planta (tela de medição, **📐 Escala**) para ter os comprimentos em metros.
4. **Abrir rotas na planta**: toque num cabo para ver o caminho, ou num trecho para ver quais cabos passam nele.
   Se já existe eletrocalha no corredor, desenhe com **▭ Eletrocalha**: as rotas passam a usá-la.
   Equipamento não encontrado? Use **📍 Posicionar** ou **✦ Localizar com IA**.
5. **Exportar rotas (CSV)**: cada cabo com o comprimento estimado e os trechos por onde passa, mais a ocupação de cada trecho.
