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
- Os dados ficam salvos no próprio aparelho (AsyncStorage, mais arquivos no celular ou IndexedDB na web).

## Usar no iPhone/Android pela web

A versão web é publicada automaticamente no GitHub Pages a cada push:
**https://luislandroid.github.io/luislandroid/**

No iPhone, abra o link no Safari e toque em **Compartilhar → Adicionar à Tela de Início**. O app ganha ícone e abre em tela cheia.
No Android, abra no Chrome e use o menu **⋮ → Adicionar à tela inicial**.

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
src/components/          PlanCanvas (planta + SVG), revisão da IA, editor de item, UI
src/lib/                 tipos, geometria, store, IA, importação, relatórios
```

## Uso rápido

1. Crie um projeto e importe a planta.
2. Abra a planta e, em **📐 Escala**, toque nas pontas de uma cota e digite a medida.
3. Escolha um item no topo e toque na planta para medir. Ou toque em **✦ Takeoff IA**.
4. Veja o total na aba **Orçamento** e exporte em PDF ou CSV.
