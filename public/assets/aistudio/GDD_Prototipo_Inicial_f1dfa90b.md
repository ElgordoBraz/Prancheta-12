# GDD — Protótipo Inicial: Manager Territorial & Leilão Offline

> **Plataforma alvo:** Web App 100% offline no navegador (React + TypeScript)  
> **Escopo do MVP:** Mini-Copa de 4 clubes (3 rodadas em pontos corridos ou Semifinal + Final)

---

## 1. Visão Geral e Pilares

O jogo une **gestão de elenco sob escassez** (inspirada em *100 pra Cada*) com uma **partida tática territorial em tempo real com pausa livre** (inspirada em *Rebel Inc.* e *FTL*). O jogador não controla passes ou chutes com joystick, nem assiste passivamente a um simulador de texto: ele lê o campo, gerencia o dilema do *cobertor curto* e arrasta blocos e craques em tempo real.

---

## 2. Loop Principal da Mini-Copa

1. **Leilão Offline (Pré-temporada):** Disputa por jogadores contra 3 clubes bots com orçamento de R$ 100.
2. **Negociação de Contrato:** Pós-martelo rápido com medidor de clima do empresário.
3. **Prancheta Tática:** Definição das **duas formações** (Defesa e Ataque) e escalação dos 11 titulares + 3 reservas.
4. **Partida Territorial (12 Zonas):** ~2 a 3 minutos em tempo real com pausa tática livre.
5. **Pós-Jogo:** Atualização de tabela, fadiga acumulada para o próximo confronto e uso de reservas.

---

## 3. Mercado: Leilão Offline & Clubes Bots

### Regras do Pregão
- **Orçamento inicial:** R$ 100 por clube (4 clubes na sala: 1 humano + 3 bots).
- **Elenco:** 14 vagas (11 titulares + 3 reservas).
- **Trava anti-falência:** Reserva obrigatória de R$ 1 por vaga vazia (o jogador nunca pode dar um lance que impeça completar as 14 vagas).
- **Cronômetro ágil:** 10 segundos por jogador anunciado, com extensão anti-snipe (+3s a cada lance nos últimos segundos) e atalhos rápidos (`+1`, `+5`, `+10`, `Passar`).
- **Preenchimento da Base:** Caso algum clube passe ou chegue ao fim sem preencher todas as 14 vagas, as vagas restantes são preenchidas automaticamente por jogadores genéricos da base (custo R$ 1, atributos baixos, sem habilidade de arrasto individual).

### Inteligência dos 3 Clubes Bots
Cada clube bot calcula o preço justo de cada atleta ($c_i = \frac{v_i}{V} \cdot B$) respeitando sua reserva mínima e aplica um **arquétipo de comportamento**:
1. **Estrelas e Operários (*Studs & Duds*):** Concentra >40% do caixa em 1 ou 2 craques e fecha o elenco com peças de R$ 1–R$ 5.
2. **Elenco Equilibrado:** Evita guerras inflacionadas por estrelas e domina a prateleira intermediária.
3. **Caçador de Pechinchas / Isca (*Value-Hunter / Baiter*):** Inflaciona alvos desejados no início para drenar caixa dos rivais e arremata jogadores bons barato no fim do leilão.

---

## 4. Negociação de Contrato (Medidor de Clima do Empresário)

Ao vencer o lance no leilão, abre-se uma negociação enxuta de **2 a 3 rodadas de proposta** para fechar o vínculo:
- **Alavancas do Técnico:**
  - *Papel no Elenco:* Titular Absoluto / Peça-Chave / Rodízio / Reserva.
  - *Incentivo / Luvas ou Promessa Tática:* Bônus de desempenho ou garantia de estilo de jogo.
- **Medidor de Clima do Empresário (4 níveis visíveis):**
  - 🟢 **Feliz:** Aceita imediatamente ou pede ajuste mínimo.
  - 🟡 **Razoável:** Faz uma contraproposta clara.
  - 🟠 **Irritado:** Última chance; exige concessão relevante.
  - 🔴 **Rompido:** Encerra a negociação; o atleta recusa o contrato (volta ao mercado ou assina com o próximo clube interessado).

---

## 5. Prancheta Tática: Duas Formações & Controle Híbrido

O técnico configura **duas formações** para os mesmos 11 titulares:
- **Formação Sem a Bola (Defesa):** Ex.: `4-4-2` ou `4-4-1-1`.
- **Formação Com a Bola (Ataque):** Ex.: `3-4-3` ou `4-2-3-1`.
- Quando a posse muda em campo, o time inicia automaticamente a transição posicional entre as duas formações (respeitando o tempo de deslocamento de cada peça).

### Controle Híbrido na Partida (Blocos + Craques Individuais)
- **Arrasto por Blocos Táticos (padrão):** O jogador arrasta blocos (ex.: *Linha Defensiva*, *Bloco de Meio-Campo*, *Alas*, *Ataque*) entre as zonas para compactar, avançar ou recuar setores inteiros.
- **Arrasto Individual (Habilidades Especiais):** Jogadores comprados no leilão com habilidades táticas específicas podem ser **destacados do bloco e arrastados individualmente** pelo mapa:
  - *Infiltração na Área:* Meia-atacante pode ser arrastado do meio para a área adversária como segundo atacante.
  - *Corredor Livre (Ala/Ponta):* Sobe da linha defensiva/meio até a linha de fundo sem quebrar a zaga.
  - *Box-to-Box / Cão de Guarda:* Volante pode ser deslocado lateralmente para fechar cercos em qualquer faixa.

---

## 6. Motor da Partida: Guerra Territorial em 12 Zonas

### Estrutura do Tabuleiro e Tempo
- **12 Zonas Táticas:** 3 faixas (*Esquerda*, *Meio*, *Direita*) × 4 linhas (*Área Própria*, *Defesa*, *Meio*, *Ataque/Área Rival*).
- **Duração:** ~2 a 3 minutos em tempo real (90 minutos acelerados).
- **Pausa Tática Livre:** Botão de pausa (barra de espaço) congela o relógio a qualquer instante para ler o mapa, planejar cercos ou reposicionar blocos e craques.
- **Tempo de Deslocamento & Fadiga:** Peças não se teletransportam; viajam entre zonas conforme sua **Velocidade**. Trocas constantes drenam o **Fôlego**, tornando peças cansadas mais lentas no mapa e mais fracas nos duelos (valorizando os 3 reservas).

### Os Dois Estados do Mapa
1. **Sem a Bola (Contenção e Cerco):**
   - Zonas vermelhas acendem onde o adversário concentra posse e pressão.
   - Colocar 1 peça na zona da bola **contém** o avanço; posicionar peças nas zonas adjacentes fecha as rotas de passe (**Armadilha de Pressão / Cerco**), virando a barra de pressão a favor do seu time até gerar o **desarme**.
   - **Dilema do cobertor curto:** Puxar um lateral ou volante para cercar o meio deixa o flanco oposto exposto a uma inversão de bola.
2. **Com a Bola (Caça ao Espaço):**
   - Zonas com acúmulo de marcadores rivais ficam "pesadas" (alto risco de perda). Zonas abandonadas pelo rival brilham como **espaços livres**.
   - O jogador arrasta seus blocos/craques para os espaços vazios adjacentes à bola para acelerar a progressão.

### Gatilho de Gol (Resolução Automática Ponderada)
- Ao levar a bola à última linha (zona de finalização) com **superioridade numérica** ou **isolando um atacante em 1×1 limpo**, dispara a **Chance Clara de Gol**.
- A finalização é resolvida automaticamente com base nos atributos do atacante contra o goleiro/zagueiro + bônus da vantagem territorial criada no mapa, com feedback visual imediato na zona.

### Conexão Direta dos Atributos do Leilão com o Mapa
- **Velocidade:** Tempo de viagem menor ao ser arrastado entre zonas.
- **Físico / Fôlego:** Resiste a múltiplas transições de setor antes da queda de rendimento.
- **Técnica / Drible:** Mantém a posse e progride mesmo em zonas "vermelhas" cercadas.
- **Visão de Jogo:** Permite passes longos/inversões pulando uma zona diretamente para um espaço livre.
- **Finalização / Defesa:** Define a taxa de conversão/bloqueio nas Chances Claras.

### Ações da Beira do Campo (Cooldowns) & Substituições
- **Inversão de Bola:** Transfere imediatamente o foco da posse para o flanco oposto livre.
- **Pressão Pós-Perda:** Bônus temporário de velocidade de cerco por alguns segundos ao perder a bola (alto custo de fôlego).
- **Linha de Impedimento:** Avança o bloco defensivo para tentar travar infiltrações nas costas (alto risco se falhar).
- **Substituições:** Até 3 trocas durante a partida para renovar fôlego ou mudar perfis de habilidade em campo.

---

## 7. Roteiro Enxuto de Construção do Protótipo

1. **Fase 1 — Motor de Partida Isolado:** Campo de 12 zonas com 2 times fixos (1 caro vs. 1 barato), pausa livre, transição Ataque/Defesa, arrasto de blocos + 2 craques individuais, e os 3 gritos em cooldown.
2. **Fase 2 — Calibragem Elenco vs. Habilidade:** Validar que o jogador experiente sofre com o time barato contra o time caro no piloto automático, mas consegue vencer usando leitura territorial e cercos.
3. **Fase 3 — Leilão Offline + Negociação:** Implementar a sala com 3 clubes bots (arquétipos + preço justo), cronômetro 10s + anti-snipe, reserva R$ 1 e tela de negociação com medidor de clima do empresário.
4. **Fase 4 — Mini-Copa de 4 Clubes:** Conectar o fluxo `Leilão -> Negociação -> Prancheta (2 Formações) -> 3 Partidas com Fadiga -> Campeão`.
