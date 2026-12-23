# Sistema visual do AraLearn

O sistema visual ajuda a pessoa a responder três perguntas durante o uso: onde
estou, o que posso fazer e o que acabou de mudar. O conteúdo didático ocupa o
primeiro plano; cor, movimento e elementos decorativos tornam perceptíveis a
estrutura, a seleção e o estado das ações.

A mesma linguagem visual atende **Estudo** e **Autoria**. Os dois espaços mantêm
a identidade do curso, mas oferecem controles diferentes porque estudar,
planejar, inspecionar e corrigir são atividades distintas. O
[roteiro de avaliação humana](roteiro-aceitacao-humana-autoria.md) organiza a
verificação desses percursos. A [matriz técnica](matriz-conformidade-tecnica.md)
relaciona cada capacidade à implementação e aos testes; a avaliação visual
examina as telas na versão e no ambiente em uso.

## Fundamentos

As regras de aparência ficam em folhas de estilo
[CSS](https://developer.mozilla.org/pt-BR/docs/Web/CSS), a linguagem que define a
apresentação dos elementos da página. Em vez de cada componente repetir cores e
espaços literais, o AraLearn usa variáveis nomeadas pela função que desempenham,
como `action-primary`, `text-secondary` e `status-danger`. O componente escolhe
a função visual; os modos claro e escuro fornecem o valor correspondente.

Essa organização permite ajustar contraste e coerência numa origem comum.
Uma mudança na cor do texto secundário, por exemplo, alcança os componentes que
usam esse papel, em vez de exigir substituições isoladas em cada tela.

Os princípios vigentes são:

1. posição, espaço, tamanho e peso constroem a hierarquia antes da cor;
2. nenhuma informação depende apenas de cor, forma ou movimento;
3. ações frequentes têm nome compreensível e área de toque adequada;
4. detalhes aparecem no contexto em que podem ser usados;
5. o modo de cor preserva conteúdo, resposta e estado do curso;
6. a largura de leitura continua contida em telas grandes;
7. representações acadêmicas preservam suas convenções;
8. uma ação local responde sem aguardar a rede quando já possui os dados
   necessários.

[Material Design](https://developer.android.com/codelabs/m3-design-theming),
[Fluent](https://fluent2.microsoft.design/design-tokens) e [Wikimedia
Codex](https://doc.wikimedia.org/codex/latest/design-tokens/definition-and-structure.html)
oferecem referências para a organização de temas e variáveis de estilo.
O AraLearn implementa sua própria composição de componentes e navegação.

## Variáveis de estilo e modos de cor

O tema centraliza os valores usados pelos componentes. As variáveis de
`public/styles-tokens.css` se distribuem em três níveis: valores básicos,
funções na interface e ajustes específicos dos componentes.

Os valores básicos definem cores, espaços, tipografia, raios de borda e
movimento. Os papéis semânticos associam esses valores a funções, como texto,
ação ou estado. Os ajustes dos componentes derivam desses papéis e conservam
sua relação com o tema.

Cores literais pertencem ao nível básico. Componentes e imagens vetoriais em
SVG usam as variáveis que descrevem a função da cor. A verificação de contraste
examina cada combinação efetivamente exibida, considerando o texto e a
superfície em que aparece.

O seletor oferece **Sistema**, **Claro** e **Escuro**. A opção **Sistema**
acompanha `prefers-color-scheme`, a preferência de cor informada pelo sistema
operacional. Uma escolha explícita prevalece e fica no dispositivo.
`data-theme-preference` conserva a preferência, e `data-color-mode` registra o
modo resultante. A troca ocorre sem recarregar o curso ou consultar a rede.

O modo escuro usa superfícies cinza-escuras e níveis de texto distintos. Preto e
branco absolutos são reservados às situações em que o contraste medido os exige.
A mesma relação semântica deve permanecer reconhecível nos dois modos.

A escolha do modo de cor depende da tarefa e das condições de uso. Numa tarefa
específica de revisão de texto, a polaridade positiva, com texto escuro sobre
fundo claro, apresentou desempenho melhor e pupilas menores
([Piepenbrock et al. (2014)](referencias.md#ref-piepenbrock2014polarity)). Em outro
experimento, realizado à noite com baixa iluminação da tela e do ambiente, o
modo escuro apresentou menores marcadores objetivos de fadiga, enquanto o claro
recebeu maior preferência subjetiva; contraste mais alto foi preferido nos dois
casos ([Xie et al. (2021)](referencias.md#ref-xie2021colormode)). Tarefa,
luminância, iluminação e medida mudam a interpretação. O produto oferece
escolha de tema, e a verificação examina contraste e legibilidade nos dois modos.

## Estrutura do produto

A interface principal é **Estudo**. No alto da tela inicial, o seletor de área apresenta **Estudo** e **Perfil**. **Perfil** é uma página reservada, sem campos nem coleta de dados: a pessoa pode estudar sem preenchê-lo. O identificador público e a foto opcional continuam em **Configurações → Conta** e servem ao compartilhamento.

O curso reúne módulos, lições, microssequências didáticas e unidades de estudo. A explicação compartilhada desenvolve o assunto e suas fontes, enquanto as unidades organizam ensino e prática. O [modelo didático](modelo-didatico.md) explica essas relações.

Na prévia do curso selecionado, **Ações deste curso** abre um menu compacto. Conforme propriedade, conexão e progresso, ele reúne **Compartilhar curso**, **Fontes e arquivos**, **Áudio do curso**, **Copiar curso**, **Zerar progresso** e a ação de excluir um curso próprio, sair de um compartilhado ou remover a cópia local de um público. O diálogo informa o alcance antes de confirmar. A lista de cursos destaca a relação de acesso sem acrescentar sufixos ao título.

### Edição direta e assistência

O proprietário encontra **Visualizar**, **Editar** e **Assistência por IA** no contexto da unidade. A edição direta realça apenas os campos textuais permitidos pelo componente e preserva título, fontes e vínculos. **Desfazer** e **Refazer** atuam no rascunho; **Salvar edição** valida e grava; **Cancelar** restaura o estado anterior. A barra de edição conserva alvo, foco e geometria estável.

Nos níveis de curso, módulo, lição e microssequência, **Editar** permite alterar título, objetivo e ordem dos elementos filhos. Na explicação, **Editar explicação** altera o título e os campos textuais disponíveis no próprio painel; **Salvar explicação** e **Cancelar edição** ficam no cabeçalho e as ferramentas de consulta são desabilitadas durante a edição.

**Assistência por IA** abre com um toque na unidade ou na Explicação. A seleção de trechos é opcional. Toque no texto destacado para comparar uma reescrita. A troca de unidade carrega apenas o histórico correspondente. O [capítulo de assistência](assistencia-por-ia.md) descreve o contexto enviado e as opções de edição.

Não há uma área de Autoria no aplicativo. O assistente externo conectado pelo MCP consulta e altera o mesmo curso com a autorização da conta; a declaração de revisão, a inspeção e as decisões sobre observações possuem tarefas próprias.

### Atualização e preservação de rascunhos

No modo automático, retornar a outra aba ou recuperar a conexão provoca a releitura dos dados gerais e da área visível. No modo manual, a sincronização do estudo aguarda o acionamento da nuvem. Verificações de acesso e gravações explicitamente solicitadas continuam ativas. O indicador de nuvem comunica atualização, pendência, falha, ausência de conexão ou conflito.

Durante a releitura, o conteúdo confirmado conserva posição e dimensões. O painel ativo, o ponto de leitura e o foco permanecem. Uma edição direta, uma explicação aberta ou um diálogo com alterações pendentes adiam a substituição para conservar o trabalho local. Em caso de resposta incerta, uma nova tentativa mantém o mesmo pedido para confirmar seu efeito antes de iniciar outro.

### Estudo e retomada

**Estudo** conserva navegação própria, com foco na unidade atual, na prática e na retomada. **Voltar** restaura a origem real, a rolagem e o foco; **Home** oferece a saída global. Links `#/estudo/<curso>[/<módulo>/<lição>/<microssequência>/<unidade>]` identificam o objeto. Os parâmetros opcionais `alvo`, `id` e `revisao` levam a uma unidade, a uma explicação ou à versão indicada.

Um endereço inválido, indisponível ou sem autorização mostra erro e oferece voltar ao início de Estudo, sem selecionar outro curso. A entrada pela autenticação preserva o destino; o cancelamento só mantém um curso público confirmado.

Na entrada, o seletor **Curso** mostra a prévia com objetivo, progresso, módulos, lições e disponibilidade local. **Abrir** inicia a navegação; uma posição salva permite retomar o percurso. A fila **Rever** lista as unidades marcadas e permite abrir ou remover cada item, com **Desfazer**.

## Cartões e listas

Os cartões de módulo, lição, microssequência e unidade mantêm título e rodapé estáveis. Apenas o texto da descrição rola dentro da área própria, sem conter o toque encadeado da página. A altura útil varia entre 220 e 240 px conforme a altura da tela, e a descrição vazia não cria região focável.

O cartão de resumo mantém o título fixo e torna apenas o corpo descritivo rolável. O toque que alcança o fim da descrição continua para a área principal de leitura. Um resumo sem descrição não recebe foco de região vazia.

## Sobreposições e diálogos

Os diálogos de **Compartilhar curso**, **Fontes e arquivos**, **Áudio do curso** e **Criar curso privado** mantêm a mesma largura da coluna, cabeçalho estável, rolagem interna e foco contido. **Voltar**, **Fechar** e Escape seguem a ordem da sobreposição e devolvem o foco ao acionador. No Android, essa ordem antecede o retorno do percurso e o encerramento do aplicativo.

A altura de cada painel depende da área disponível e do tipo de tarefa. Os limites
compartilhados são `--sheet-height` e `--sheet-tall-height`. Textos, avisos, respostas
e prévias têm rolagem própria. Os campos de uma linha e os botões de ícone usam
`--tap` (44 px). A área de mensagem mantém essa altura mesmo quando há várias
linhas. Um teclado virtual que reduz a área disponível pode mudar o enquadramento.

No **Estudo**, o painel da calculadora fica dentro da unidade ou da Explicação.
As seis fileiras de controles, com intervalos de 2 px, borda e margens internas,
ocupam 280 px quando há espaço. Em telas baixas a leitura conserva uma faixa
rolável e o painel permite alcançar as teclas por rolagem. Alternar entre
números, funções e ajuda preserva a geometria. O mesmo ícone abre e fecha a
calculadora. Fechar libera toda a área de leitura e mantém a última conta.

A conversa também divide a moldura com a leitura. A barra superior, o campo de
mensagem e a navegação ficam fixos ao trocar de serviço, receber texto ou
comparar uma sugestão. A pessoa pode ampliar a conversa quando houver espaço.
O botão de assistência também fecha o painel. A Explicação reserva espaço para
avisos no próprio cabeçalho.

## Tipografia, espaço e forma

A tipografia usa famílias do sistema para permanecer disponível sem conexão e
conservar métricas adequadas a cada plataforma. A unidade `rem` expressa um
tamanho em relação à fonte do elemento raiz da página. A prosa principal parte
de `--type-prose`, com 0,96875 rem: isso equivale a 15,5 px quando a raiz tem
16 px. A entrelinha é de 1,5.

Cartões e explicação usam o mesmo papel `--resource-text`: cinza `gray-700` no
claro e `gray-300` no escuro. O apoio usa `--resource-text-secondary`, distinto
do papel de indisponibilidade. Títulos distinguem os níveis necessários, e o
texto corrido usa alinhamento à esquerda.

A escala mantém 1 rem para alternativas e valores principais, 0,9375 rem para
código e tabelas, 0,875 rem para legendas e 0,8125 rem para metadados. Conteúdo
extenso usa o espaço de leitura e a rolagem disponíveis, conservando esses
tamanhos. Títulos de unidade preservam maiúsculas, minúsculas e símbolos do
autor, incluindo grafias como `TCP`, `pH` e `NaCl`.

Código, terminal e alternativas de código usam `--font-mono`, mantendo espaços,
linhas e literais. As notações especializadas conservam suas próprias
exigências: fontes matemáticas, transcrição pelo Alfabeto Fonético
Internacional (IPA), glosas que alinham formas e significados e anotações de
leitura *ruby*. O mesmo cuidado se aplica a caracteres chineses, japoneses e
coreanos (CJK) e à escrita da direita para a esquerda (RTL). O
[catálogo de componentes](componentes-didaticos.md) explica as representações
que usam essas convenções.

O [inventário tipográfico do
catálogo](componentes-didaticos.md#inventário-tipográfico-do-catálogo) relaciona
os 34 pacotes, os módulos que os apresentam na tela — seus *renderers* — e os
casos extremos pertinentes. Os [testes
 tipográficos](../tests/runtime/resource-typography.test.js) conferem as
variáveis de estilo, o contraste das combinações declaradas e a preservação
textual. A inspeção no navegador complementa esses testes com métricas das
fontes instaladas, reorganização do texto (*reflow*) e legibilidade na tela.
Ela inclui largura de 320 CSS px, ampliação de 200%, temas e interação.

Imagens SVG com geometria calculada mantêm a família e o tamanho usados no
cálculo. Aplicar outra métrica tipográfica depois desse cálculo pode desalinhá-las.
Fórmulas, diagramas e notações também podem exigir métricas próprias: o tamanho
óptico acompanha o texto ao redor, e a ampliação preserva em conjunto os rótulos
e a geometria.

A interface usa títulos de 16 px, com peso entre 550 e 600, controles textuais de
14 px e apoio de 13 px. Cinzas legíveis e pesos moderados organizam as tarefas;
negrito destaca rótulos que precisam de ênfase. A prosa, as fórmulas e os
elementos internos dos componentes conservam seus papéis tipográficos próprios.

### Dimensões e estabilidade

A largura e a altura dos quadros acompanham a janela e a disposição da tela.
Texto integral permanece disponível por rolagem local e teclado. A abertura de
detalhes conserva a posição dos cartões vizinhos. Nas listas de navegação, as
ações ocupam um rodapé interno estável, separado da descrição; parágrafos e
tabelas dentro do leitor recebem a altura necessária ao conteúdo.

Voltar, sincronização e configurações mantêm suas posições em **Estudo**,
inclusive com barras de rolagem de computador e durante a edição. Avisos novos
preservam esse alinhamento. Confirmações de sucesso são fecháveis e breves;
erros ou respostas incertas mantêm um sinal no menu. A explicação e a ação de
recuperação podem ser abertas a partir dele, conservando o rodapé acessível.

A edição direta aberta na unidade ou na explicação mantém o cabeçalho e a
navegação de **Estudo** em toda a hierarquia. Salvar ou cancelar devolve a
posição e o foco ao contexto editado. Voltar com um rascunho ou uma gravação
incerta exige decidir se o estado deve ser mantido ou descartado. Descartar a
recuperação conserva eventuais dados já salvos no servidor e mantém separado o
percurso de estudo.

Nos níveis estruturais, **Cancelar** e **Salvar** ficam lado a lado no rodapé,
fora da área de rolagem, independentemente da quantidade de texto. Na tela
inicial de Estudo, o cabeçalho alinha voltar, nuvem e configurações, enquanto
**Ações deste curso** e **Criar curso privado** permanecem acessíveis na prévia.
Falhas de leitura e criação preservam a seleção e os cartões; a recuperação de
uma criação incerta mantém o pedido original até a confirmação ou o descarte.

**Fontes e arquivos** abre em um diálogo sobreposto de altura estável, com título
curto e dados completos em detalhes revelados. Referência, arquivos, âncoras e
observações mantêm seus dados e ações; fechar retorna ao foco de origem.
**Compartilhar curso** revela visibilidade, permissões de leitura e cópia,
manutenção de ações individuais por ícone e autorização explícita para cópias
independentes.

Espaços derivam de uma escala previsível; cantos e sombras indicam agrupamento
ou sobreposição funcional. Metadados podem ser menores que a prosa, mas
continuam legíveis com ampliação de texto. Controles principais preservam área
interativa de pelo menos 44 por 44 px. Controles repetidos dentro de uma prática
podem usar 28 por 28 px quando a densidade do objeto exige.

O critério 2.5.8 das [diretrizes WCAG
2.2](https://www.w3.org/TR/WCAG22/#target-size-minimum), de nível AA, estabelece
alvos de pelo menos 24 por 24 CSS px, com exceções definidas na própria norma.
A avaliação considera também a separação entre alvos, o teclado e o foco.

## Ícones, rótulos e foco

Ícones funcionais são imagens vetoriais SVG monocromáticas numa grade comum.
O valor CSS `currentColor` faz com que herdem a cor do controle em que aparecem.
Um ícone sem texto visível recebe nome acessível. O estado combina rótulo, forma
e cor para permitir seu reconhecimento.

Nas telas principais, os controles usam ícones com nomes acessíveis. Menus e
ajustes revelados admitem rótulos. A propriedade do curso é comunicada por
iconografia e estado acessível, com cor como reforço; o título conserva o nome
do curso, sem acrescentar sufixos como `· Seu Curso`.

Rótulos descrevem a tarefa. Identificadores de pacote e versões técnicas
pertencem às consultas especializadas e ao diagnóstico. Um formato como JSON
aparece quando ajuda a reconhecer o arquivo exportado. A interface comum usa
palavras do trabalho, como curso, unidade de estudo e fonte. O
[vocabulário controlado](vocabulario-controlado.md) reúne os nomes canônicos.

Contorno, cursor, foco e aparência correspondem à ação disponível. O foco
visível identifica o controle ativo. A aparência de botão fica restrita aos
elementos acionáveis; a indicação de edição identifica os campos que podem ser
alterados, em vez de abranger indistintamente a unidade.

## Componentes didáticos e representações

Cada [pacote de componente](componentes-didaticos.md) implementa uma
representação ou forma de resposta e usa variáveis `resource-*` para seus
papéis visuais. Gráficos usam também `data-series-*` para distinguir séries de
dados nos modos claro e escuro.

SVGs usam classes, variáveis e `currentColor` quando isso preserva a semântica.
Séries se distinguem também por rótulo, forma, traço ou padrão. Eixos, unidades e
legendas permanecem explícitos. Código, lacunas, respostas e foco oferecem
indicações além da cor.

[Vega](https://vega.github.io/vega/) desenha gráficos a partir de dados;
[Graphviz](https://graphviz.org/documentation/) calcula posições e conexões de
diagramas; [MathML](https://developer.mozilla.org/pt-BR/docs/Web/MathML)
representa notação matemática no navegador. Esses recursos seguem os mesmos
papéis visuais quando suas convenções permitem. A avaliação confere tanto a
legibilidade quanto a pertinência didática, incluindo a escala de um gráfico e
as relações representadas num diagrama.

Diagramas extensos conservam tamanho legível numa área própria. Toque e arrasto
dentro dela movem a representação; a pinça altera a ampliação; gestos fora dela
navegam na unidade. O teclado alcança a área e seus controles. A tela cheia
mantém ações de reduzir, ampliar e retornar, preservando a função de consulta.

O grafo matemático compartilha os controles de enquadramento, ampliação e
retorno dos diagramas. Nos mapas de memória em telas estreitas, os endereços
inicial e final delimitam a descrição em linhas próprias, preservando a largura
de leitura e a ordem dos segmentos.

## Prática, retorno e movimento

Seleção, resposta correta, resposta incorreta, foco e indisponibilidade são
comunicados por texto, forma e cor. A resposta esperada aparece depois de uma
ação explícita. A pessoa pode tentar novamente e consultar o retorno para
compreender a solução. O estado pessoal registra o avanço e as marcas de
retomada.

O controle principal confere a tentativa. Se houver erro, **Tentar de novo** e
**Ver resposta** permitem continuar o trabalho. Depois do acerto ou da consulta
à resposta, **Continuar** apresenta o retorno adicional preparado pela autoria,
quando existente; o acionamento seguinte avança para a próxima unidade. O
[guia do estudante](guia-estudante.md#responder-a-uma-prática) acompanha esse ciclo.

O aplicativo guarda a conclusão no dispositivo antes de avançar. Se essa
gravação local falhar, informa o problema e permite tentar novamente. O envio
ao servidor segue pela fila de sincronização e pode acontecer depois, inclusive
após o retorno da conexão.

A unidade usa a altura útil disponível e mantém a rolagem vertical dentro do
cartão. Conteúdo curto e longo conservam a mesma moldura e a área inferior de
ações; o interior rola quando necessário. Numa lacuna preenchível, a orientação
de preenchimento pertence à lacuna ativa. Limpar uma resposta preserva os
valores das lacunas vizinhas.

O movimento conserva continuidade espacial ou explica uma mudança de estado.
A preferência `prefers-reduced-motion`, configurada no sistema para reduzir
animações, encurta transições e elimina movimento decorativo contínuo. Navegar,
voltar, confirmar e cancelar respondem independentemente da duração da animação.

## Área segura, sobreposições e mensagens

A **área segura** é o espaço que permite apresentar conteúdo e controles sem
sobreposição com recortes da tela ou elementos do sistema do dispositivo.
A interface a respeita nas quatro bordas. Cabeçalhos reservam altura estável,
e ações globais mantêm o mesmo alinhamento entre telas. O espaço da barra de
rolagem é reservado para conservar a posição dos controles.

Menus, seletores e diálogos fecham por ação explícita, clique externo e `Esc`
quando a operação permite. Sobreposições mantêm o foco em seu interior e o
devolvem ao controle de origem ao fechar. Mensagens transitórias conservam
acessíveis o controle de avanço e as ações de retomada.

Painéis sobrepostos e diálogos mantêm dimensões externas estáveis. Quando o
conteúdo varia ou cresce, ele rola internamente, preservando barra superior,
área inferior de ações e controle de origem. Mudanças de modo, seleção,
validação, edição e estado mantêm posição, dimensões, rolagem e foco dos
elementos cuja função permanece igual.

**Configurações** aplica essa regra às áreas de conta, aparência, sincronização,
conexão do assistente e manutenção administrativa. Os detalhes conservam a altura do painel e a
rolagem interna; **Voltar** ocupa o espaço reservado, mantendo o alinhamento de
título e **Fechar**.

Confirmações de alterações sensíveis pertencem à interface do produto. O diálogo
informa a ação e seu alcance, oferece cancelar e confirmar com rótulos próprios
para a consequência e mantém o foco contido. Essa apresentação substitui a
janela nativa do navegador. Quando uma operação já foi autorizada e confirmada
na aplicação de conversa, a releitura no AraLearn apresenta seu resultado, sem
solicitar novamente a mesma decisão.

## Acessibilidade e verificação

As diretrizes de acessibilidade para conteúdo web,
[WCAG 2.2](https://www.w3.org/TR/WCAG22/), são a referência técnica. A
recomendação consultada para a implementação é a de 12 de dezembro de 2024;
a bibliografia também conserva a edição de 2023 originalmente citada. O
roteiro abrange contraste textual e não textual, ampliação de 200%,
reorganização do conteúdo, teclado e toque. Também confere nome, papel e estado
acessíveis, alternativas a gestos e preferência de movimento reduzido.

As larguras de referência são 360, 390 e 430 px no celular e 1280 px no
computador, nos modos claro e escuro. Em cada combinação, confira a coluna
centralizada de até 430 px e o acesso ao último conteúdo. No Estudo, a rolagem
vertical fica na área principal; na unidade, a leitura rola no interior do
cartão e mantém seus controles disponíveis. Tabelas e diagramas podem usar
rolagem ou enquadramento próprios.

A avaliação procura conteúdo recortado, controles inacessíveis e deslocamentos
inesperados, incluindo textos extensos e estados intermediários. Os percursos
cobrem duas abas, perda e retorno da conexão, endereços diretos, área segura,
clique externo, `Esc` e retorno do foco. **Rever** é aberto e fechado pelo
teclado, com mudança perceptível no indicador. Na cópia de curso, a autorização
continua explícita; tentar editar o original de outra pessoa mantém separado o
procedimento de criar uma cópia.

O teste que acompanha o percurso completo da autoria fica em
`tests/e2e/course-authoring-cutover.spec.js`. A galeria dos componentes é
reconstruída por `npm run resources:gallery:visual`. Resultados e casos
condicionados ficam nas verificações da revisão executada. A compreensão por
pessoas leigas é examinada em avaliação com participantes.

A verificação de autoria compara os estados anterior e posterior às alterações
no planejamento, nos parâmetros, nas fontes e nas declarações de revisão.
Seletores e ações conservam dimensões, posição e foco; a assistência tem nome
acessível contextual e dica de uso. Depois da publicação, uma rodada no Chrome
confere a versão efetivamente disponível.

As capturas versionadas abaixo documentam composições anteriores da entrada de
**Estudo**. Servem à comparação histórica; a verificação da versão corrente
produz novas evidências nas mesmas condições:

| Largura | Tema claro | Tema escuro |
|---:|---|---|
| 360 px | [captura](screenshots/study/study-home-360-light.png) | [captura](screenshots/study/study-home-360-dark.png) |
| 390 px | [captura](screenshots/study/study-home-390-light.png) | [captura](screenshots/study/study-home-390-dark.png) |
| 430 px | [captura](screenshots/study/study-home-430-light.png) | [captura](screenshots/study/study-home-430-dark.png) |
| 1280 px | [captura](screenshots/study/study-home-1280-light.png) | [captura](screenshots/study/study-home-1280-dark.png) |

A captura móvel anterior conserva a referência do conteúdo e dos controles
dentro de uma unidade:

![Unidade de estudo em tela móvel clara, com conteúdo central e controles
iconográficos.](screenshots/study/study-card-390-light.png)

A lista de cursos registra a composição de **Autoria** na mesma largura:

![Lista de cursos da Autoria em tela móvel clara, com busca, criação e três
cursos.](screenshots/authoring/authoring-courses-390-light.png)

Cada captura registra o conjunto de dados, o modo e o tamanho usados naquele
momento. A avaliação visual reúne essas imagens e a interação exercitada, com
atenção a foco, rolagem, textos extensos e estados intermediários. Os registros
técnicos de console e rede ajudam a investigar falhas. A decisão humana fica
associada à versão e ao alcance efetivamente examinados.

## Critério de conclusão visual

A conclusão exige verificar a mesma versão nos quatro tamanhos de referência,
com toque e teclado. Os componentes devem usar as variáveis semânticas e
preservar os modos de cor e o significado pedagógico. A leitura e os controles
precisam permanecer acessíveis, incluindo o conteúdo extenso, sem recorte ou
rolagem horizontal acidental. Cada componente conserva uma responsabilidade
própria na apresentação e na interação.

## Referências técnicas

- [Material Design 3: temas acessíveis](https://developer.android.com/codelabs/m3-design-theming)
- [Fluent 2: variáveis de estilo](https://fluent2.microsoft.design/design-tokens)
- [Wikimedia Codex: estrutura de variáveis](https://doc.wikimedia.org/codex/latest/design-tokens/definition-and-structure.html)
- [Wikimedia Codex: modos alternativos](https://doc.wikimedia.org/codex/latest/using-codex/adrs/08-adr-color-modes.html)
- [Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/)

<!-- referências locais: início -->

## Referências

- [Piepenbrock et al. (2014)](referencias.md#ref-piepenbrock2014polarity): Cosima Piepenbrock; Susanne Mayr; Axel Buchner (2014). **Smaller Pupil Size and Better Proofreading Performance with Positive than with Negative Polarity Displays.** *Ergonomics*, 57(11), p. 1670–1677.
- [Xie et al. (2021)](referencias.md#ref-xie2021colormode): Xiaojiao Xie; Fanghao Song; Yan Liu; Shurui Wang; Dong Yu (2021). **Study on the Effects of Display Color Mode and Luminance Contrast on Visual Fatigue.** *IEEE Access*, 9, p. 35915–35923.

<!-- referências locais: fim -->
