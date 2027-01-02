# Registro de mudanças

Todas as mudanças relevantes deste projeto serão registradas aqui.

Cada entrada conserva os nomes e a arquitetura do período em que a mudança foi
feita. Para compreender o produto vigente, comece pelo [mapa da
documentação](docs/README.md); o [glossário técnico](docs/glossario-tecnico.md)
explica os termos usados na implementação atual.

## [0.0.171] - 2027-01-02

### Corrigido

- Ao conferir a escrita com autocorreção, o revisor identifica a instrução e o comentário pelo campo da atividade salva. A conferência recupera os textos nesses campos e evita que uma transcrição longa ou a junção de parágrafos interrompa o trabalho.
- A revisão distingue uma instrução ausente, um retorno sem referência válida e a falta de uma verificação da tarefa com dados diferentes.

## [0.0.170] - 2027-01-01

### Corrigido

- Ao reler uma aula extensa, a autoria podia omitir uma tela intermediária e depois exigir uma citação dela. Agora verifica o tamanho do pedido com todos os campos e inclui a aula inteira quando ela cabe.
- Se a revisão exigir mais de uma leitura, a autoria compara trechos em conjunto, confere as citações e verifica se a decisão preservou todas as correções apontadas.

## [0.0.169] - 2027-01-01

### Corrigido

- Ao revisar uma aula, uma citação que não aparecia no texto salvo podia interromper o pedido inteiro. Agora a autoria relê o campo em questão e confere se a decisão continua compatível com ele. Se faltar uma citação literal ou houver dúvida sobre a decisão, a revisão fica pendente.

## [0.0.168] - 2027-01-01

### Corrigido

- Ao revisar uma atividade escrita, a autoria volta às decisões confirmadas na conversa para distinguir autocorreção de entrega obrigatória. Corrigir outra parte da aula podia fazer a revisão perder essa distinção.
- Para aceitar a escrita pessoal, a revisão confere a orientação anterior à escolha e os critérios disponíveis depois da tentativa. A escolha de uma alternativa não comprova a produção do texto.

## [0.0.167] - 2027-01-01

### Corrigido

- A revisão de contas confere se a explicação de uma alternativa rejeita o erro de propósito. Uma frase falsa em uma opção incorreta podia gerar um pedido indevido de correção.
- Os comentários preservam a referência à alternativa mesmo quando uma das opções não tem comentário. Em células com várias frases, a conferência pode localizar uma frase inteira na linha indicada.
- A revisão também verifica se uma expressão e uma quantidade repetidas, juntas, permitem escolher a resposta sem resolver o exercício.

## [0.0.166] - 2027-01-01

### Corrigido

- A revisão de uma aula salva volta a verificar se o formato das alternativas permite acertar sem consultar os dados. A tentativa inicial continua independente do gabarito.
- Quando falta localizar uma passagem, a revisão pode conferir a citação na tela correspondente sem repetir as leituras já justificadas. Uma correção ainda sem apoio continua bloqueada.

## [0.0.165] - 2027-01-01

### Corrigido

- Ao rever várias telas de uma aula extensa, o aplicativo guarda no rascunho as alterações propostas para cada uma. A retomada aproveita o que já foi feito e a conferência das fontes pode pedir somente as justificativas que faltam. O conjunto é verificado antes de salvar.

## [0.0.164] - 2027-01-01

### Corrigido

- A revisão de uma aula extensa pode ajustar o capítulo e recompor práticas na mesma emenda. O aplicativo conserva os vínculos com o plano, divide a leitura por telas inteiras quando necessário e confere o conjunto antes de salvar.

## [0.0.163] - 2027-01-01

### Corrigido

- A revisão de aulas extensas separa o percurso das unidades da consulta ao capítulo quando necessário. A conferência em grupos mantém juntos o exercício e os comentários, preserva os vínculos com as fontes e retoma do ponto interrompido.

## [0.0.162] - 2027-01-01

### Corrigido

- A revisão compara a correção proposta com o trecho da aula. Ao distinguir um ajuste na explicação de uma regra nova, exige evidência no texto correspondente.
- Na edição de atividades, a IA confere se o erro descrito em cada comentário leva ao resultado da opção e se basta resolver uma parte da tarefa para acertar.

## [0.0.161] - 2027-01-01

### Corrigido

- A autoria distingue a continuação de um rascunho da revisão de uma aula já salva.
- Ao revisar perguntas, a IA considera o embaralhamento das opções no estudo. Identificadores internos deixam de valer como citações da tela.
- A revisão verifica se a combinação de valores nas alternativas revela a resposta sem consultar os dados da atividade.

## [0.0.160] - 2027-01-01

### Corrigido

- Ao ajustar o pedido de uma aula em andamento, a autoria recupera as passagens a corrigir junto com o rascunho e confere o resultado de novo.
- Em aulas extensas, uma mudança na análise de uma prática deixa de invalidar por si só a leitura de trechos que não incluem essa atividade.

## [0.0.159] - 2026-12-31

### Corrigido

- A revisão distingue correções em campos diferentes do mesmo capítulo.
  Se a conversa parou por confundi-las, o rascunho pode ser retomado.
- Antes de comparar as aulas, o aplicativo confere se os trechos
  associados às fontes ainda aparecem no material em edição.
- Para rever uma aula extensa, a IA pode consultar apenas as obras e
  passagens citadas nela, preservando a consulta ao original.

## [0.0.158] - 2026-12-31

### Corrigido

- Durante a revisão do rascunho, a IA pode corrigir os trechos afetados
  na explicação e nas atividades sem reescrever o capítulo inteiro.
  A revisão volta a conferir o conjunto antes de salvar.
- A conversa permite retomar a correção de um capítulo interrompida
  pelo limite de tamanho da resposta.

## [0.0.157] - 2026-12-31

### Corrigido

- A revisão de atividades verifica se um exemplo já entrega a resposta.
  Em questões de seleção múltipla, confere o conjunto inteiro das opções.
  Distingue dados da atividade de identificadores internos e datas.
- A conversa permite retomar um rascunho cuja revisão parou ao fazer
  essa conferência, sem precisar pedir outra vez a redação da aula.

## [0.0.156] - 2026-12-31

### Corrigido

- Quando uma resposta longa é cortada, a autoria pode escrever o capítulo
  por trechos e preservar os anteriores ao retomar. A Explicação só segue
  para conferência como um capítulo reunido com suas fontes.
- Se o serviço interromper uma sequência com várias ideias, a autoria pode
  desenvolver a ideia atual e deixar as demais para as unidades seguintes.

## [0.0.155] - 2026-12-31

### Corrigido

- Na autoria, o aplicativo aguarda mais tempo pelas respostas longas da IA
  que combinam raciocínio e redação. A pessoa pode interromper a espera e
  retomar o trabalho salvo. As consultas breves mantêm o prazo anterior.

## [0.0.154] - 2026-12-31

### Corrigido

- A verificação de acesso durante a autoria pode recuperar uma interrupção
  breve de conexão quando a sincronização automática está ativa. Uma recusa de
  acesso continua interrompendo a tarefa.
- Em dispositivos com o relógio atrasado, o aplicativo considera também a
  duração recebida ao entrar ou renovar a sessão para antecipar a renovação.
- Ao retomar uma conversa, o aviso de pausa identifica a etapa interrompida,
  mesmo quando o último registro salvo era de uma atividade anterior.

## [0.0.153] - 2026-12-31

### Corrigido

- Nas conversas de autoria e de estudo, blocos entre linhas de três crases
  aparecem separados do texto, com a linguagem indicada e a indentação original.
- A conversa de autoria usa a mesma escala de texto do cartão. As ações de
  confirmar e recusar usam ícones com nomes acessíveis junto à pergunta.
- O contorno de foco fica dentro do campo ou botão, inclusive nos formulários,
  nas atividades e na edição de conteúdo.
- Ao planejar um curso, a conversa pode conferir um objetivo que menciona o
  tema da lição e corrigir o item em dúvida sem refazer a distribuição das
  demais lições. O trabalho fica disponível para retomar no mesmo dispositivo.

## [0.0.152] - 2026-12-31

### Corrigido

- Quando a criação exige entrar novamente, a conversa indica como voltar à
  mesma conta neste dispositivo. O pedido, a proposta e os anexos salvos ficam
  disponíveis para retomar o trabalho. A verificação ocorre antes de enviar um
  novo pedido à IA e outra vez ao confirmar a criação.
- A preparação de propostas com vários anexos admite respostas mais longas.
  Quando o serviço corta uma resposta por falta de espaço, a recuperação
  dispõe de tempo proporcional ao limite maior de saída. A conversa avisa se
  a espera terminar sem resposta.

## [0.0.151] - 2026-12-30

### Adicionado

- Nas contas com autoria habilitada, **Novo curso** abre uma conversa para planejar o curso e produzir aulas por partes. Você pode anexar PDF ou TXT, conferir a proposta, pausar e retomar no mesmo aparelho. **Plano e produção** distingue o conteúdo planejado do que já pode ser estudado.
- A assistência e a autoria oferecem a opção **Vercel Token Pass**. A chave desse serviço fica no aparelho. Você precisa autorizar o consumo de autoria em cada dispositivo.

### Alterado

- Ao compartilhar um curso, você pode localizar a pessoa pelo identificador público e escolher se ela pode fazer uma cópia. Uma cópia já feita continua independente do original.
- Na assistência durante o estudo, a revisão de uma prática considera se você já tentou responder.

## [0.0.150] - 2026-12-24

### Alterado

- Em **Configurar IA**, o botão de informação ao lado de **Serviço** mostra onde a chave fica salva e como a conversa é enviada. Ao fechar o aviso, os campos preenchidos e a mensagem em rascunho permanecem no painel.

## [0.0.149] - 2026-12-24

### Corrigido

- Ao revisar uma unidade, microssequência ou lição, a assistência preserva os recursos necessários até a tentativa. A tabela pode passar para o corpo da questão. A proteção continua ao reabrir ou copiar o curso, inclusive quando uma prática aguarda revisão.
- A assistência considera o pedido completo ao conferir diagramas de entidades e relacionamentos. Na autoria, alterar os recursos de um percurso mantém as escolhas do outro.
- Ao desdobrar uma unidade, a assistência pode salvar a nova etapa sem perder as referências das unidades já existentes.

## [0.0.148] - 2026-12-23

### Corrigido

- Ao retomar o planejamento, a autoria e a assistência de estudo recuperam os componentes escolhidos para a Explicação e as unidades. A conferência da produção volta a indicar quando um recurso previsto chega tarde para a primeira atividade que depende dele.

## [0.0.147] - 2026-12-23

### Alterado

- Toque na calculadora para abrir o teclado na unidade ou na Explicação. Toque novamente para recuperar toda a área de leitura. O último cálculo fica disponível neste dispositivo, inclusive ao mudar de unidade.
- A Explicação aproveita mais altura da tela. A leitura tem rolagem própria enquanto você calcula ou conversa com a IA.
- No seu próprio curso, use a Assistência por IA para tirar dúvidas sem esconder a navegação. A IA recebe o contexto da microssequência. Cada unidade e cada Explicação guardam sua conversa separadamente no aparelho.
- Compare sugestões de reescrita tocando no trecho destacado. Você também pode solicitar mudanças de representação ou novas unidades e avaliar a prévia antes de salvar.
- A conversa aceita DeepSeek e OpenCode Go. A chave de cada serviço fica cifrada no dispositivo e pode ser apagada em **Configurar IA**.
- O planejamento pelo assistente conectado apresenta o catálogo instalado e guarda o que o estudante precisa ler em cada percurso. A revisão aponta onde falta um componente previsto.
- Os diagramas de entidade e relacionamento mostram o mínimo e o máximo na ordem de leitura de cada ponta. A Explicação pode usar o título da microssequência.

## [0.0.146] - 2026-12-23

### Alterado

- Na revisão de um curso pelo assistente conectado via MCP, as configurações idênticas de várias unidades aparecem uma única vez em cada comparação. Isso reduz a repetição de informações sem omitir os textos, as atividades, os comentários das respostas ou as fontes de cada unidade.

## [0.0.145] - 2026-12-21

### Corrigido

- Estudo e Perfil mantêm o cabeçalho, as abas e o cartão inicial na mesma posição. O título e o texto de Perfil seguem o padrão de Estudo.
- Ao expandir textos nos painéis de estudo e nas configurações, o conteúdo seguinte desce e a rolagem ocorre dentro do painel. A janela e os controles fixos permanecem no lugar.
- Para quem estuda sem conta, a opção Conta abre diretamente a tela de entrada e cadastro. O botão de remover dados do dispositivo fica à direita do texto, alinhado com Fechar.
- Os campos e as ações de criação de curso ficam acessíveis em telas pequenas. As janelas de fontes, áudio, cópia e compartilhamento mantêm suas dimensões durante a consulta.

## [0.0.144] - 2026-12-21

### Alterado

- Ao escrever uma aula, o assistente recebe orientação para explicar o assunto diretamente, apresentar valores e símbolos no contexto e esclarecer o que um código identifica quando isso for relevante.
- Na revisão, o assistente confere o que as fontes permitem concluir, a função de cada passagem e o sentido dos títulos e das retomadas. Ao corrigir uma aula, deve preservar as explicações necessárias e manter os pareceres fora do texto de estudo.

## [0.0.143] - 2026-12-20

### Alterado

- Ao preparar um curso, o assistente passa a verificar o que o estudante pode concluir em cada percurso e a procurar outras interpretações dos mesmos dados. A prática pede uma decisão em uma situação nova, com comentários depois da tentativa.
- Uma unidade pode desenvolver em conjunto ideias que dependem uma da outra ou dividir a explicação em etapas. O assistente recebe orientações para retomar o dado necessário e preservar o que já estava claro.

### Corrigido

- O limite calculado para uma versão anterior da unidade podia impedir a ampliação do texto. O ajuste preserva os limites definidos pelo autor ou pela pesquisa.
- Ao reorganizar unidades, o assistente pode mover uma citação para a passagem correspondente sem manter uma cópia no lugar antigo.

## [0.0.142] - 2026-12-20

### Alterado

- Ao criar um curso, o assistente recebe orientações para desenvolver a Explicação como um capítulo autônomo e ensinar o conteúdo necessário nas próprias unidades, mesmo que o estudante deixe o capítulo fechado.
- A revisão pede que o assistente confira as fontes, reconstrua o raciocínio antes de ver a solução e preserve, ao corrigir, as passagens que já estavam claras.

### Removido

- A conexão com o ChatGPT usa apenas o plugin MCP. O AraLearn deixou de oferecer a integração por Actions e o cadastro de clientes para GPTs personalizados.

### Corrigido

- A revisão distingue o que está no capítulo, o que a prática pede e o que aparece no comentário depois da resposta. Uma passagem de outra atividade não comprova esse comentário.
- O assistente pode chegar à mesma conclusão em duas unidades com exemplos próprios. O repertório que a revisão admite como pré-requisito vem do mapa do curso.

## [0.0.141] - 2026-12-19

### Alterado

- O Estudo passa a concentrar a escolha e a abertura de cursos, a fila Rever, a criação de um curso privado e as ações de compartilhamento, fontes e arquivos, áudio, cópia, reinício de progresso e exclusão ou saída. O seletor Perfil fica reservado e não coleta dados.
- O proprietário pode editar diretamente no Estudo o título, o objetivo, a ordem, os textos das unidades e da Explicação, com desfazer, refazer e Assistência por IA. Cópias somente leitura bloqueiam a edição, e os controles continuam alcançáveis no celular.
- O assistente orienta a criação e a revisão conforme a tarefa, sem exigir a configuração de preferências de autoria. As 49 ferramentas do MCP e as 28 operações de Actions devolvem links de estudo para abrir as unidades e a Explicação.
- Quem já estudou um curso público removido pode consultar suas conclusões e a última posição em cada lição no histórico pessoal.

### Corrigido

- Ao atualizar o Android, quem tinha apenas o catálogo e a navegação de visitante de uma versão incompatível pode abrir o Estudo e manter o tema escolhido. O aplicativo avisa quando separa esses dados.
- O aviso de resposta incorreta fica mais direto e mantém o comentário da alternativa. Um link de estudo inválido ou sem acesso informa o problema sem abrir outro curso.

## [0.0.140] - 2026-12-19

### Alterado

- Você pode pedir um curso em uma frase. Para personalizá-lo, basta acrescentar uma orientação. As escolhas já feitas continuam valendo e é possível consultar de onde vieram.
- O assistente recebe orientações mais curtas para explicar cada ideia, mostrar como aplicá-la e propor uma tentativa com outros dados.
- Na revisão, o assistente lê o conteúdo na ordem de estudo antes de conferir a solução e identifica os pontos que merecem correção.

## [0.0.139] - 2026-12-17

### Corrigido

- Ao retomar a escrita pelo MCP ou por Actions, o assistente recupera o objetivo do curso, o público informado e as orientações que se aplicam ao trecho escolhido.
- A prévia das unidades segue a ordem de estudo mesmo quando elas chegam fora de ordem. Na revisão, o assistente vê o cabeçalho da microssequência, as quebras de parágrafo e a instrução de seleção exibida ao estudante.
- Nas atividades de escolha, a instrução de seleção aparece uma única vez quando já está no fim da pergunta.

## [0.0.138] - 2026-12-17

### Alterado

- Ao criar ou retomar um curso pelo MCP ou por Actions, o assistente recebe orientações mais curtas e pode desenvolver uma explicação ao longo de várias telas, conforme o assunto e o que o estudante já sabe.
- Na revisão do curso salvo, o assistente verifica se o leitor entende a pergunta e se interpretações diferentes podem levar a respostas diferentes.

## [0.0.137] - 2026-12-17

### Corrigido

- Nas atividades de preencher lacunas, a instrução aparece antes do primeiro campo, inclusive nas tabelas. Assim, você pode conferir o formato pedido antes de responder.

### Alterado

- A revisão de cursos extensos pelo assistente reaproveita os cálculos já feitos e permite retomar a leitura depois de uma interrupção.
- Ao criar um curso pelo MCP ou por Actions, o assistente recebe orientações para escolher exemplos que mostrem o efeito de inverter uma relação e conferir se a atividade exige aplicar a regra ensinada.

## [0.0.136] - 2026-12-16

### Alterado

- Ao criar um curso pelo MCP ou por Actions, o assistente recebe a orientação de reler o conteúdo salvo antes de consultar a solução e os comentários de cada atividade. A revisão da IA fica separada da aprovação e da declaração de revisão humana.
- Ao retomar a criação, o assistente pode identificar quais telas e explicações ainda precisam de revisão. Se uma correção alterar o que uma atividade pressupõe, o AraLearn pede outra leitura dos trechos afetados.

### Corrigido

- Em telas estreitas com texto ampliado, os botões do comentário de resposta passam para a linha seguinte quando falta espaço.

## [0.0.135] - 2026-10-21

### Alterado

- A prévia editorial paginada pode continuar com `curso` e `continuacao` quando a leitura preparada estiver disponível, sem reenviar o candidato; a forma completa com os mesmos argumentos continua aceita quando essa leitura não estiver disponível.
- A continuação preserva a leitura, a base, as permissões e as verificações de acesso já conferidas. Preparar ou continuar a prévia não grava unidades nem explicações no curso.
- A descrição de conclusão distingue o acumulado salvo do novo candidato antes de finalizar a Parte.

## [0.0.134] - 2026-10-21

### Corrigido

- Na autoria de uma unidade nova, quando escolhas automáticas de calibração ainda faltam, o preparo informa a unidade e os parâmetros pendentes e orienta preencher `configuracao.parametros` e `configuracao.motivo` no próprio candidato antes de repetir a preparação.
- Uma calibração ainda incompleta não é apresentada como indisponibilidade de serviço; fixações do autor e da pesquisa e bloqueios reais de configuração continuam sendo preservados. `ready` continua sendo uma conferência estrutural, não uma garantia de qualidade semântica.

## [0.0.133] - 2026-10-21

### Alterado

- A preparação editorial mostra o conteúdo destinado ao estudante em prévia paginada, vincula a gravação ao candidato revisado e orienta sobre contexto, autoria, exemplos e feedback.
- A verificação de reconstrução cobre novas tabelas sem permissões automáticas e preserva o acesso controlado.

## [0.0.132] - 2026-10-19

### Corrigido

- A consulta do repertório instrucional lê apenas a estrutura e os itens necessários, preserva a revisão do curso e informa a cobertura já aplicada em referências utilizáveis na autoria, sem reconstruir a revisão global. (#534)

- A barra de rolagem do estudo deixa espaço para o texto em telas móveis, preservando a largura do conteúdo, o alinhamento e a geometria dos controles. (#532)
- O comentário após o acerto reserva a mesma folga para a barra de rolagem, sem mudar o painel, o texto ou o controle de continuação. (#533)
- Leituras extensas são transferidas para o banco em lotes limitados e só ficam disponíveis após a verificação integral do texto; interrupções preservam os limites de armazenamento e não expõem conteúdo parcial.

- A preparação de leituras extensas evita materializações repetidas no banco, mantendo a ordem dos trechos, o texto integral e as verificações de acesso e integridade.
- A preparação de exportações e revisões extensas utiliza o orçamento restante da operação para salvar a leitura, sem interrupção antecipada pelo prazo de consultas curtas nem repetição automática da escrita. (#526)
- As continuações de exportação e revisão conservam a leitura preparada entre instâncias do serviço e transferem somente os próximos trechos. Acesso, seleção e alterações continuam sendo verificados; uma leitura expirada pede reiniciar a consulta sem remontar o curso a cada fragmento. (#524)
- A resolução dos parâmetros pedagógicos consulta somente os escopos pertinentes, reduzindo leituras repetidas do banco durante análises e exportações de cursos extensos, sem alterar valores, motivos ou precedência. (#522)

- A exportação de autoria comporta cursos extensos dentro do limite de 32 MiB, preserva o documento integral e reutiliza sua preparação nas continuações, com nova verificação de acesso, edição e observações.
- A inspeção identifica tentativas de ordenação causal ou procedural cujo erro oferece apenas um retorno genérico, sem confundir o comentário disponível após o acerto com ajuda durante a tentativa.
- A leitura extensa de revisão evita executar a manutenção de observações a cada continuação, preservando as verificações de acesso e de alterações no conteúdo. (#516)
- A leitura de revisão resolve a página pelo índice compacto antes de carregar o plano, transfere só corpos de explicação usados pelo recorte e revalida todas as dependências antes de reutilizar a leitura. (#517)
- Quando o serviço sinaliza restrição de uso, o aplicativo preserva o erro terminal e não repete a chamada nem pede nova autenticação. (#518)

## [0.0.131] - 2026-10-19

### Corrigido

- Exportar autoria e comparar cursos localizam unidades pelo índice compacto, mantendo a seleção correta em cursos extensos sem reduzir o documento exportado.
- A triagem de inspeções aplica a mesma seleção por posição global ou pelo escopo escolhido, sem incluir unidades de outros recortes.

## [0.0.130] - 2026-10-19

### Corrigido

- As consultas de repertório e configuração mostram cada oportunidade aplicada, sua operação e suas variações, preservando os demais dados autorais já salvos.
- A revisão de unidades selecionadas em cursos extensos respeita o limite de conteúdo por página e continua a seleção global sem hidratar antecipadamente as unidades seguintes.

## [0.0.128] - 2026-10-18

### Corrigido

- O Planejamento volta a carregar em cursos extensos cujo conteúdo explicativo excede o limite da leitura completa. A consulta do mapa curricular preserva sua estrutura, referências e controles de acesso.

## [0.0.127] - 2026-10-18

### Corrigido

- Na prévia de autoria, voltar de uma referência mantém o trecho citado visível abaixo da navegação fixa, preservando as dimensões e o alinhamento da interface.
- Na autoria, o uso de uma referência de revisão humana em uma inspeção por IA, ou vice-versa, passa a indicar a referência correta sem pedir uma releitura desnecessária. Referências válidas já emitidas continuam aceitas.

## [0.0.126] - 2026-10-18

### Corrigido

- Adiciona triagem paginada de inspeções atuais sem ler conteúdo ou fontes e oferece referências posicionais para reabrir o mesmo alvo na auditoria formal.
- Avança o contrato público de autoria para 11.8.0 e a revisão do esquema para 20261018160627.

## [0.0.125] - 2026-10-18

### Corrigido

- Na prévia de autoria, tentar carregar referências novamente relê o curso e a unidade quando a revisão mudou, preservando rascunhos e a posição de leitura. Conflitos persistentes continuam visíveis, sem repetir a recuperação automaticamente.

## [0.0.124] - 2026-10-18

### Corrigido

- A conclusão de uma Parte já salva preserva as bases aplicadas às unidades, sem tentar recapturá-las na ausência de conteúdo novo. Pareceres e pendências pedagógicas existentes permanecem separados da conclusão técnica.

## [0.0.123] - 2026-10-18

### Corrigido

- A conclusão de uma Parte já salva deixa de falhar ao fechar sem conteúdo novo. O conteúdo e os pareceres existentes são preservados, incluindo pendências pedagógicas: concluir a Parte não significa aprová-las.
- O painel identifica a decisão automática como configuração, distinguindo-a do valor aplicado na produção existente, sem alterar a disposição dos controles.

## [0.0.122] - 2026-10-17

### Adicionado

- Ao terminar uma Parte que já teve todas as suas unidades salvas, o fluxo de autoria pode concluí-la sem reenviar nem regravar conteúdo. A conclusão valida o acumulado, as dependências e a cobertura, atualiza somente o estado técnico da Parte e mantém unidades, fontes, aplicações e configuração existentes.
- A consulta de preparo aceita o mesmo fechamento para informar se o conteúdo salvo está pronto, sem gravar nada.

### Corrigido

- A conclusão sem conteúdo novo deixa de marcar inspeções atuais como pendentes ou orientar uma segunda leitura completa. Pareceres de IA e revisões humanas preservados continuam atuais; somente inspeções realmente pendentes ou obsoletas precisam ser examinadas.

## [0.0.121] - 2026-10-17

### Desempenho

- A preparação de revisão passa a projetar somente currículo, explicações, dependências, escopo, cobertura e partes usados na leitura.
- Proveniência de análise, progresso por parte, contagens e material de aprovação do mapa deixam de ampliar cada fragmento.
- O acesso do proprietário, a revisão corrente e as invalidações de digest permanecem; o plano v5 e os demais consumidores não mudam.

## [0.0.120] - 2026-10-17

### Corrigido

Ao inspecionar uma prática de ordenação, a auditoria pedagógica passa a reconhecer como material apresentado os rótulos dos itens que o estudante realmente vê e reordena. Continuam fora da evidência positiva respostas ocultas, identificadores internos, metadados e sequências que não foram materializadas.

Ao consultar o repertório instrucional de uma unidade, o desenho aplicado passa a ser devolvido em campo próprio, sem ser confundido com o recibo de uma escrita. Executor, MCP e Actions preservam a configuração real ou nula; recibos ausentes, expirados ou malformados continuam falhando de forma fechada.

Se a consulta que valida o carimbo de uma revisão falhar, a continuação é interrompida com o erro e o diagnóstico originais, sem tratar a falha como ausência de cache nem multiplicar leituras. Apenas a detecção de que o Curso avançou permite recompor a página e aplicar a verificação final.

## [0.0.119] - 2026-10-17

### Corrigido

- Ao ajustar várias escolhas de autoria em um único pedido, a configuração é salva por inteiro ou não é alterada. Se a confirmação chegar mas a leitura dos valores efetivos falhar, o AraLearn informa que a alteração já está salva e oferece a tentativa exata para consulta, sem pedir que o ajuste seja enviado novamente.
- A preparação de uma revisão lê o recorte estrutural sem recalcular a revisão global de cada microssequência, mantendo o contexto exibido, as dependências e as verificações de continuação.

## [0.0.118] - 2026-10-17

### Adicionado

- Ao retomar a materialização de uma parte, o recibo é recuperado nativamente pelo mesmo curso e pela mesma microssequência: o recorte é paginado, os totais vêm por estado e a ordenação não elege candidato por si.
- Tentativa em processamento, recibo expirado e recibo ilegível são declarados com a próxima decisão humana em vez de virarem ausência de efeito.

### Corrigido

- Ao atualizar a Explicação que já está aberta, a tabela da leitura conserva também a rolagem horizontal: o quadro volta à mesma coluna em que a pessoa estava, junto do corpo e do foco que já eram preservados.
- Uma atualização que reabre a Explicação não descarta mais a posição guardada quando a folha já está fora do documento.
- Um lote de configuração com várias unidades e justificativas completas deixa de ser recusado por um teto herdado: o orçamento do comando instrucional passa a acompanhar o da leitura do desenho, e o excesso real responde com erro próprio de tamanho antes de qualquer escrita.

## [0.0.117] - 2026-10-16

### Corrigido

- Ao atualizar em segundo plano a Explicação que já está aberta, a posição de leitura, o foco da âncora de referência e o quadro da explicação permanecem onde a pessoa estava.
- Nas tabelas da leitura, um endereço ou token técnico (IPv4, máscara, IPv6, caminho) ocupa a largura que o próprio valor pede e quebra apenas entre os grupos, nunca no meio de um octeto ou hexteto; palavras longas deixam de ser hifenizadas e o comando com endereço permanece legível na matriz de cinco colunas.

## [0.0.116] - 2026-10-16

### Corrigido

- Em tabelas de até três colunas na leitura, a largura de cada coluna passa a seguir o próprio conteúdo, em vez de reservar o piso fixo para o rótulo curto; a moldura cresce apenas o que as palavras pedem e rola dentro do controle quando o conteúdo não cabe. O controle Explicação de 44×44, a moldura externa do card e a rolagem própria permanecem preservados.

## [0.0.115] - 2026-10-16

### Corrigido

- O planejamento de cursos extensos transporta as microssequências dos lotes por referência ao currículo, preservando os dados completos e a base de aprovação sem duplicar explicações na resposta do banco.
- Uma revisão de fonte admite até 64 identidades de âncora, com orçamento de 128 KiB. A manutenção que não aumenta o volume de um acervo antigo continua disponível; recusas de capacidade e tamanho informam a causa ao autor. Os limites de comandos por lote, âncoras por vínculo e leitura da fonte permanecem preservados.

## [0.0.114] - 2026-10-16

### Desempenho

- A leitura humana da auditoria deixa de repetir literalmente a fonte integral idêntica e a abertura que já é o primeiro texto apresentado do alvo. A fonte repetida passa a viajar uma vez no registro do foco, com o vínculo apontando a posição, e a abertura redundante sai como remissão para o texto apresentado. A expansão reconstrói base, referência, ordem e variantes exatamente como antes, sem mudar o parecer nem o significado da leitura.

## [0.0.113] - 2026-10-16

### Corrigido

- A revelação do retorno autoral de uma prática passa a concluir no assentamento das citações da própria conferência. Quando a linha de marcadores entra na tela e os marcadores de referência são inseridos no fluxo do texto, a última linha do retorno deixava a banda visível; agora a revelação é reaplicada uma única vez nesse assentamento e descartada se a posição esperada do painel mudar, se a unidade mudar ou se outra tentativa substituir a conferência. Sem rolagem de página, sem mudança de foco, seleção ou progresso.

## [0.0.112] - 2026-10-16

### Corrigido

- Na prática de escolha, o retorno autoral da alternativa marcada volta a ser alcançável depois de conferir. O retorno é renderizado dentro da alternativa, no painel de leitura, e ficava abaixo da dobra enquanto o dock mostrava apenas o rótulo do estado. A conferência passa a revelar uma única vez o retorno da alternativa marcada incorreta do próprio bloco e, no erro por omissão, o de uma alternativa marcada; sem retorno declarado nada é revelado. A rolagem é local ao painel, sem alterar layout, foco ou progresso, e no acerto o comentário final mantém a prioridade.

## [0.0.111] - 2026-10-16

### Desempenho

- A validação de fundamentação do parecer de inspeção deixa de refazer a varredura de todas as folhas da base a cada citação. Cada trecho citado e cada folha da base passam a ser normalizados uma única vez, com deduplicação, e a conferência compara apenas os valores distintos. O critério de aceitação não muda: título, plano, envelope do componente, resposta oculta e enum de controle seguem sem demonstrar apresentação, e a normalização de Unicode, caixa e espaços é a mesma.

## [0.0.110] - 2026-10-16

### Adicionado

- A autoria de lacunas e ordenações permite declarar um retorno para cada decisão incorreta. O leitor apresenta apenas os retornos pertinentes à tentativa, respeitando equivalentes aceitos e posições corretas. A inspeção pedagógica distingue o rótulo padrão, o texto autoral, o estado e a condição em que cada retorno pode aparecer, sem confundir presença de feedback com adequação pedagógica.
- O painel de fontes identifica o papel declarado de cada vínculo, distinguindo uma obra que informou a elaboração de uma passagem que sustenta uma afirmação. Os retornos às ocorrências acompanham a ordem de leitura.

### Corrigido

- O nome acessível e a dica do botão de avanço anunciam "Conferir resposta" enquanto há uma tentativa pendente, reservando "Ver comentário da unidade" para a ação que realmente abre o comentário. O botão continua exibindo somente o ícone.
- A leitura de fontes reconcilia uma revisão desatualizada com o conteúdo corrente antes de tentar novamente. A recuperação preserva o contexto do estudante e não aplica resultados atrasados após navegação, fechamento ou início de edição; conflitos persistentes permanecem explícitos.
- O contrato de inspeção explica como retomar uma escrita incerta com a mesma referência e o mesmo parecer. Um recibo existente é recuperado sem duplicação; sem recibo, a base é validada antes de registrar. Identidades incompatíveis recebem um conflito específico.

## [0.0.109] - 2026-10-15

### Corrigido

- Quando uma correção de prosa invalidava a declaração de desenho de unidades em duas ou mais microssequências do mesmo curso, nenhuma ordem de comandos conseguia restaurá-las: a guarda de "introdução anterior" valida o curso inteiro, mas cada pedido cobria uma única microssequência. `registrar_aplicacoes_instrucionais` passa a aceitar, num único pedido atômico, unidades existentes de várias microssequências do mesmo curso quando `microssequencia` é omitida; o texto, a configuração aplicada, as fontes, as posições e a origem editorial são preservados, unidades omitidas permanecem intactas e a recusa reverte o lote inteiro. Com `microssequencia`, o recorte continua sendo uma microssequência, e `aplicar_configuracao_instrucional` segue exigindo-a.

## [0.0.108] - 2026-10-14

### Corrigido

- Na unidade que tem Fontes, entrar e sair da edição deixa de deslocar o cabeçalho e a área de leitura: a linha do título reserva a altura do controle "Fontes da unidade" nessa unidade, que só aparece fora da edição. Unidades sem Fontes mantêm a geometria atual, e o rodapé e os alvos de toque seguem iguais.

## [0.0.107] - 2026-10-14

### Adicionado

- `materializar_parte` aceita `recuperacao`, o objeto devolvido por `course_write_uncertain`, para consultar o recibo da tentativa original sem reenviar o payload, sem repetir o preparo e sem reaplicar a escrita. A consulta distingue recibo confirmado, escrita em voo, ausência de recibo e recibo expirado; ausência ou expiração não provam reversão nem autorizam reaplicar a escrita.

### Corrigido

- O controle que abre a Explicação no leitor volta a mostrar somente o ícone, preservando nome acessível, `title` e o estado anunciado. A reserva de duas linhas que compensava o rótulo sai do rodapé, e a área de leitura recupera 44px a 360px sem mudar altura, largura, topo e alinhamento ao entrar e sair da edição; a edição passa a ancorar os controles na mesma base da leitura.
- No leitor, as tabelas textuais passam a caber na coluna de leitura em vez de exigirem rolagem horizontal por causa da própria moldura, mantendo rótulo e conteúdo próximos; tabelas largas conservam a rolagem dentro da moldura, sem estourar a página. A verificação mede a geometria real de `table`, `truth_table` e `state_transition_table`, na Unidade e na Explicação, nas larguras de referência.

## [0.0.106] - 2026-10-14

### Corrigido

- As formas explicativas de unidades materializadas passam a ser declaradas em um objeto completo no contrato de autoria, mantendo a exigência de forma aplicada ou justificativa de não aplicabilidade.

## [0.0.105] - 2026-10-13

### Adicionado

- No Estudo, a calculadora fica disponível como apoio contextual mesmo quando a autoria não incluiu o bloco na unidade; ela calcula o que o estudante digita, mas não extrai nem resolve a expressão do enunciado, não preenche a resposta e não avalia o que o estudante fez.
- A inspeção passa a distinguir os apoios declarados na autoria dos oferecidos pelo Estudo, a expor o percurso real do foco e o início efetivo de cada unidade, e a sinalizar quando a operação exige cálculo.
- A descoberta de componentes identifica, entre os candidatos, os que declaram uma ferramenta (`manifest.tool`).

### Corrigido

- A inspeção positiva passa a exigir evidência do material apresentado no próprio alvo: título, envelope do componente, plano e Explicação compartilhada identificam, mas não demonstram a apresentação.
- Uma quebra de parágrafo passa a se distinguir de uma quebra de linha: recursos de prosa vizinhos usam o degrau de seção, como ocorre entre dois parágrafos de um recurso.
- O controle da Explicação passa a exibir o rótulo visível "Explicação", preservando o alvo de toque.

### Documentação

- Componentes didáticos, autoria por MCP e ferramentas de cálculo acompanham o comportamento corrente, incluindo o apoio contextual do Estudo e o critério de evidência da inspeção.

## [0.0.104] - 2026-10-08

### Corrigido

- A leitura de auditorias extensas compartilha citações repetidas dentro de cada página, preservando o texto completo e as referências de cada alvo.
- Numa correção atômica de fontes, quando mais de uma posição poderia corresponder, é possível indicar o vínculo existente que deve ser mantido; a correção deixa de ser recusada por ambiguidade e preserva o vínculo escolhido.
- Um cliente que lê apenas o texto do retorno passa a receber a mesma classificação pública do erro, com a indicação de retomada, em vez de uma mensagem genérica. Quando o volume excederia o limite da resposta, o texto traz um resumo com código, repetibilidade e correlação e um aviso claro, preservando os detalhes de bloqueios e recuperação na resposta estruturada.
- Uma declaração de reconciliação que exige uma ideia do repertório sem informá-la, ou que repete uma referência ou deixa o motivo em branco, deixa de virar falha interna: o retorno passa a ser entrada inválida com bloqueador que indica a passagem e o papel, sem gravar nada. A validação da reconciliação não foi afrouxada.

## [0.0.103] - 2026-10-06

### Corrigido

- A repetição da mesma ficha de fonte e da mesma âncora reconhece os valores equivalentes mesmo quando o banco devolve as chaves JSON em outra ordem, preservando as identidades existentes. A ordem de autores e editores e as edições distintas continuam significativas.
- A preparação de revisão consulta uma única vez, dentro de cada requisição, a fonte usada tanto no planejamento quanto nos vínculos da Explicação. As continuações fazem uma leitura nova.

## [0.0.102] - 2026-10-06

### Corrigido

- Seleções explícitas de unidades passam a ser paginadas antes das consultas de revisão e inspeção, preservando todos os alvos e a continuidade. Unidades grandes continuam disponíveis por fragmentos literais.

## [Não publicado]

### Documentação

- Documentação revisada conforme a implementação 0.0.100, com explicações
  progressivas, contratos e procedimentos conferidos e registros históricos
  identificados. Esta atualização documental acompanha a versão existente.

## [0.0.101] - 2026-10-05

### Corrigido

- Leituras e auditoria do curso voltam a concluir quando a verificação da conexão oscila: a conferência da credencial repete a consulta dentro do mesmo prazo, em vez de encerrar a etapa.
- Quando uma etapa falha, o retorno informa se vale repetir e traz uma identificação para localizar a ocorrência, sem expor credenciais nem conteúdo do curso.
- Uma falha inesperada deixa de ser apresentada como indisponibilidade temporária: repetir sem mudança não é sugerido quando a causa não é conhecida.
- A escrita de fontes é aplicada como um único pacote: metadados, âncoras, vínculos e estilo são gravados juntos ou não são gravados, sem estado parcial.
- O catálogo de tarefas de autoria declara o formato de erro que realmente devolve, para os clientes que validam a resposta.

## [0.0.100] - 2026-10-03

### Corrigido

- Uma falha interna de credencial ou de arquivos deixa de encerrar a sessão: a pessoa continua conectada, o estado local é preservado e a indisponibilidade é informada como temporária.
- O estado físico de uma reação — (g), (s) ou (l) — permanece na mesma linha da fórmula na Explicação, sem quebrar em várias linhas.
- Dados guardados localmente por versões anteriores são migrados para o caminho corrente na primeira abertura: conteúdo, revisões históricas e observações pendentes são preservados. Uma observação que não caiba na fila corrente permanece recuperável e exportável como rascunho.
- Quando os argumentos não correspondem à tarefa de Autoria escolhida, o retorno explica quais campos essa tarefa aceita e quais são obrigatórios, sem repetir valores, referências ou tokens.

## [0.0.99] - 2026-09-30 (estabilização local)

### Corrigido

- A inspeção pedagógica considera a posição curricular das unidades. Reordenar ensino e prática desatualiza os pareceres relacionados, preservando o registro anterior e o conteúdo salvo.
- Um parecer com ressalva orienta conferir o diagnóstico e corrigir a insuficiência confirmada. A inspeção da Explicação confronta também as práticas, os retornos e os parâmetros das unidades de sua base.

## [0.0.98] - 2026-09-29 (estabilização local)

### Corrigido

- Diagramas C4 de contêineres exibem o título e a descrição completos e separados no cabeçalho da fronteira. O espaço acompanha a quebra de linhas também em explicações, unidades com editor assistido e tela inteira.

## [0.0.97] - 2026-09-29 (estabilização local)

### Corrigido

- A leitura, a comparação e a exportação de cursos deixam de retornar erro 503 quando configurações aplicadas contêm as mesmas opções em ordens diferentes. A agregação preserva origens, motivos, escopos e a contagem de unidades distintas.
- Políticas de componentes salvas em catálogos compatíveis passam a usar a identidade corrente, preservando escolhas, autoria e datas. A reconciliação evita que versões antigas dessas políticas bloqueiem sua leitura e a restauração de backups posteriores à correção.

## [0.0.96] - 2026-09-29 (estabilização local)

### Corrigido

- A consulta de fontes de uma unidade ou explicação informa a visibilidade editorial da referência no Estudo, distinguindo essa escolha das permissões de acesso aos documentos.
- A auditoria da revisão informa o alcance da seleção e de cada página lida, com pendências, pareceres completos, legados e ressalvas, sem apresentar uma consulta parcial como revisão de toda a microssequência.
- As orientações de revisão preservam pareceres atuais completos e lembram conferir a microssequência inteira após correções que podem afetar a base compartilhada.

## [0.0.95] - 2026-09-28 (estabilização local)

### Alterado

- A revisão orienta concluir a leitura das continuações antes de registrar os pareceres e reutilizar as referências dos alvos examinados enquanto a base permanecer válida.

## [0.0.94] - 2026-09-28 (estabilização local)

### Alterado

- A leitura de configuração da autoria separa a intenção solicitada do que está efetivamente aplicado na unidade, nomeando cada lado e preservando conjunto vazio, valor nulo e ausência como estados distintos.
- A edição de conteúdo conserva a calibração automática já aplicada na unidade. Intenção humana vigente, fixações e condições de pesquisa continuam prevalecendo.
- A leitura comum de revisão entrega o recorte solicitado sem carregar a base extensa de inspeção. A auditoria completa continua disponível com `auditoria: true`, preservando os critérios e a paginação.
- As referências por trecho expõem os campos necessários a cada tipo de seletor e usam a mesma representação humana na consulta e na escrita.
- As asserções de presença dos argumentos de seis ferramentas conservam as propriedades tipadas e as combinações válidas, sem uniões parciais na raiz do objeto.
- Retomada, planejamento e preparação da produção recebem orientações sobre clareza didática, explicação complementar, atividades alinhadas e fontes verificadas. Bloqueios de revisão indicam o alvo e a recuperação pertinente; gravação parcial permanece distinta de conclusão.
- Esta candidata permanece local; não há promoção ou publicação 0.0.94 neste registro.

## [0.0.93] - 2026-09-28

### Corrigido

- O escritor instrucional preserva `[]` como escolha aplicada e distingue calibração contextual pendente de conflito com condição de pesquisa.
- O adapter mantém códigos públicos distintos e mensagens seguras para calibração e conflito, sem repassar mensagem arbitrária do SQL.
- Site e backend publicados; o APK assinado permanece no rascunho da release.

## [0.0.92] - 2026-09-28

### Corrigido

- A consulta humana de componentes didáticos mostra um único exemplo preenchido da instância, em vez de repetir o mesmo exemplo no contrato e no modelo de instância.
- A descoberta de componentes deixa de expor a contabilidade interna do ranqueamento e passa a listar apenas os sinais que orientam a escolha; as limitações completas continuam no contrato do componente selecionado.
- A consulta usa vocabulário humano para lugares e compatibilidades de resposta, e o consumidor da instância resolve cada referência pelo rótulo do catálogo.
- A mensagem de aproximação passa a falar do recorte e dos filtros da consulta, sem afirmar que o repertório instalado não tem representação para o pedido.
- A orientação de descoberta acompanha apenas o primeiro trecho lógico da busca e não se repete na continuação de página nem na resposta de contrato.
- Ao fechar a tela inteira de um diagrama depois de explorar, o ponto visto é preservado mesmo quando a caixa oculta zera a rolagem e emite um evento durante o fechamento.
- O estado inline do diagrama só é anunciado depois de a posição restaurada ser aplicada, evitando que um consumidor leia a caixa ainda zerada.
- A variação exigida da prática aceita o conjunto vazio como escolha explícita de não exigir nenhuma dimensão; ausência ou valor nulo continuam pendência de calibração, e o mínimo de oportunidades segue obrigatório.
- O painel de Parâmetros rotula o conjunto vazio como “Nenhuma dimensão exigida”, mantém a formulação de pendência para o valor nulo e registra a escolha vazia como lista vazia, não como ausência.
- Uma migração nova acompanha a mudança do catálogo de parâmetros e aguarda aplicação; nenhuma contagem de migrações hospedadas é afirmada por este lote.

## [0.0.91] - 2026-09-28

### Corrigido

- Continuidade da produção autônoma expressamente autorizada para o curso, com o mapa em rascunho, sem registrar aprovação humana nem alterar as preferências da conta.
- Distinção entre a operação declarada e a tarefa apresentada na inspeção, preservando os parâmetros, suas definições e as referências de cada alvo.
- Preservação da posição e da escala dos diagramas ao entrar e sair da tela inteira.

## [0.0.90] - 2026-09-28

### Corrigido

- No Android, o cabeçalho e os controles do aplicativo respeitam o espaço das barras do sistema e dos recortes da tela, mantendo o acesso a Configurações.

## [0.0.88] - 2026-09-27

### Corrigido

- Reabrir um curso no Estudo em sincronização automática verifica alterações feitas por conversa e recupera as unidades atuais, preservando progresso pendente e o funcionamento manual ou offline.
- Fluxogramas deixam de mostrar uma junção isolada quando todos os caminhos terminam. Rótulos de arestas consideram a fonte efetivamente exibida para evitar que uma palavra curta quebre por falta de espaço calculado.
- Correções por conversa informam quando o conteúdo alterado exige reaplicação das escolhas instrucionais. A inspeção não aceita parecer de consistência enquanto essa base estiver ausente.
- A preparação da prática identifica o requisito, a quantidade declarada e as dimensões de variação que ainda faltam, preservando as escolhas instrucionais fixadas.
- Diagramas BPMN distinguem eventos iniciais, intermediários e finais, preservam títulos completos das tarefas e mostram legenda somente para os símbolos usados. A autoria aponta conexões incompatíveis, mantendo acessível o conteúdo já salvo.
- O contrato de produção compartilhado por MCP e Actions explicita a relação entre objetivo, operação do estudante e evidência da resposta, preservando as condições instrucionais escolhidas.
- A leitura de auditoria apresenta o contexto comum uma vez por microssequência, preservando os parâmetros e as referências de cada alvo. Inspeções com conteúdos ou pareceres extensos podem ser registradas sem duplicar essa base no recibo.
- A auditoria conserva as relações e os alvos internos das representações ao simplificar os metadados da leitura, e recusa um parecer consistente quando há uma falha formal BPMN conhecida no alvo.
- Repetir uma composição já confirmada recupera o resultado original mesmo após novas alterações no curso, com as mesmas verificações de acesso e identidade.

## [0.0.87] - 2026-09-27

### Corrigido

- A preparação das atividades informa quais pré-requisitos ainda precisam de conteúdo, com orientação para continuar a autoria. Etapas futuras fora do pedido não bloqueiam a produção focal.
- A recuperação do painel de parâmetros atualiza o curso e o escopo após alterações feitas por conversa, preservando rascunhos locais e devolvendo o foco ao painel.

## [0.0.86] - 2026-09-26

### Corrigido

- A autoria localiza citações a partir do trecho informado e oferece recuperação quando a passagem é ambígua, sem exigir nomes de campos internos.
- Microssequências sem ligação ao escopo ficam visíveis como pendências do mapa e precisam dessa definição antes da conclusão.
- Os ajustes de design instrucional aceitam justificativas próprias, preservando a identificação de condições de pesquisa.

- a autoria organiza as partes de produção a partir da microssequência escolhida e aplica ao salvamento o processo combinado para o curso, preservando os pontos de revisão da conta e o estado de rascunho do mapa;
- planos cartesianos só exibem convenções geométricas quando elas ajudam a distinguir tipos de objetos; regiões fechadas e trajetórias abertas recebem símbolos próprios, mantendo a legenda dos grupos comparados.

## [0.0.85] - 2026-09-26

### Corrigido

- a autoria por conversa permite combinar produção autônoma para um curso sem alterar os pontos de revisão da conta nem registrar aprovação humana; a retomada apresenta o processo e a situação do trabalho em um contexto compacto, preservando as leituras completas e focais.

## [0.0.84] - 2026-09-26

### Melhorado

- diagramas de estados, processos e contêineres ligam seus rótulos às arestas, e a abertura dos contêineres mostra objetos sem reduzir o texto para caber;
- pilhas de chamadas, sessões de terminal e mapas de memória organizam melhor função, resultado, intervalos e direção; Unidade e Explicação compartilham essas melhorias;
- a consulta de recursos na autoria permite conhecer todo o catálogo sem filtros obrigatórios; o processo automático respeita o mandato salvo sem registrar aprovação humana inexistente.

### Corrigido

- alternativas longas de lacuna preservam espaço de toque e contorno de foco, URLs extensas quebram dentro da prosa, e estados físicos de reações ficam unidos às fórmulas;
- o player distingue duração desconhecida e informada, normaliza o tempo dos motores de voz nativa e conserva a faixa ao pausar durante o início da reprodução;
- rótulos de referência em gráficos mantêm a leitura quando as séries passam por trás do texto.

## [0.0.83] - 2026-09-25

### Corrigido

- a Explicação no estudo apresenta o conteúdo e seus estados de disponibilidade sem avisos sobre o workflow de revisão autoral; os controles dessa revisão permanecem na Autoria.

## [0.0.82] - 2026-09-24

### Melhorado

- a autoria por assistentes concentra cada produção em uma microssequência, resolve referências operacionais deriváveis e reúne objetivo, explicação, prática, evidência e feedback para uma inspeção independente;
- Unidade e Explicação compartilham enquadramento de estudo, com rolagem, ampliação e tela inteira para tabelas e diagramas; rótulos, seleção e foco permanecem representáveis;
- máquinas de estados, pilhas de chamadas, sessões de terminal, memória e diagramas de sistemas apresentam hierarquia e legendas mais claras; código mostra a linguagem declarada e ordenação usa lista vertical;
- fontes e ocorrências conservam seus escopos e permitem voltar ao trecho; ações, configurações, observações, áudio e estados vazios recebem controles e retornos consistentes.

### Corrigido

- a inspeção pedagógica recusa inconsistências verificáveis e exige fundamentação no conteúdo corrente; práticas de múltipla escolha e múltiplas lacunas preservam suas capacidades e feedback específico;
- a gravação e o compartilhamento verificam disponibilidade do áudio, e a remoção de uma faixa em uso informa o impedimento sem bloquear a exclusão completa do curso;
- respostas a observações preservam o histórico e não alteram implicitamente o estado de revisão; a edição manual conserva os campos de todos os componentes vigentes.

### Removido

- resposta aberta, dicionário, gramática e leitura complementar deixam de integrar o repertório; migrações do banco e do cache local preservam conteúdo útil sem manter renderizadores legados.

## [0.0.81] - 2026-09-18

### Melhorado

- a produção focal de conteúdo valida e grava apenas o alvo e as dependências pedagógicas reais; unidades preservadas de microssequências independentes da mesma parte deixam de exigir manutenção ou nova revisão;
- escolhas já determinadas pelo curso, inclusive a calibração contextual derivável, são resolvidas durante a preparação e a gravação, sem etapa persistente nem instrução manual;
- as orientações da autoria em MCP e Actions descrevem a decisão pedagógica em linguagem natural, sem expor operações, códigos, estados internos ou referências opacas, e consolidam os impedimentos relacionados em uma única pergunta com retomada automática;
- classificar as passagens de uma Explicação deixa de exigir a cópia exata da base: a passagem pode ser indicada por um trecho curto e distintivo ou pela folha inteira, e o servidor localiza e guarda o trecho literal; o que ainda falta classificar volta com o texto exato e uma ambiguidade real devolve candidatos explícitos na mesma resposta.

### Corrigido

- a declaração de reconciliação de uma explicação deixa de acompanhar o texto quando ele muda: a edição remove a declaração anterior e a nova escrita é validada contra o conteúdo salvo antes de persistir;
- a produção parcial aceita um recorte do lote da parte, e pendências de unidades independentes não bloqueiam a conclusão do alvo, preservando conteúdo, fontes e metadados das unidades omitidas;
- a verificação da nova produção confere as relações reais do alvo: repetir uma ideia já introduzida no percurso, contradizer uma forma já desenvolvida para a mesma ideia ou repetir uma oportunidade de prática continuam bloqueados.

## [0.0.80] - 2026-09-17

### Corrigido

- a substituição de unidades existentes reutiliza a calibração já aplicada, evitando que parâmetros automáticos preenchidos bloqueiem a preparação e a materialização.

## [0.0.79] - 2026-09-17

### Corrigido

- a inspeção da explicação permite abrir áudio e demais ferramentas, respeita a configuração da versão consultada e encerra a reprodução ao fechar;
- a preparação de conteúdo identifica usos e retomadas preservados fora da Parte cuja introdução foi invalidada, indicando a ideia e a unidade que precisam ser reconciliadas antes de continuar.

## [0.0.78] - 2026-09-17

### Corrigido

- cursos antigos permitem editar e reorganizar o mapa curricular enquanto o planejamento das explicações é completado; novos conteúdos e a aprovação do mapa continuam exigindo esse planejamento.
- a preparação de conteúdo identifica a aprovação pendente do mapa antes de produzir unidades e apresenta seu diagnóstico antes do contexto extenso;
- os contratos de componentes esclarecem as combinações permitidas e o feedback necessário nas práticas.
- abrir uma unidade ao sair da autoria aguarda a atualização dos cursos, evitando que ela devolva a tela inicial durante o estudo.

## [0.0.77] - 2026-09-17

### Melhorado

- as opções de lacunas usam a mesma apresentação compacta da resposta preenchida, preservando uma área confortável de clique;
- Conectar assistente apresenta o endereço MCP diretamente e permite preparar credenciais e vincular um assistente por OpenAPI na própria conta AraLearn;
- o manual ilustrado de integração com o ChatGPT cobre MCP e Actions, com acesso pela seção de autoria do README.

### Corrigido

- pressionar uma opção de lacuna não desloca o painel nem cancela o clique, permitindo preencher a resposta e continuar o estudo;
- a preparação de conteúdo reconhece parágrafos reconciliados com quebras de linha e formatação de código, sem exigir a classificação duplicada do mesmo texto em sua representação acessível.
- as orientações dos assistentes esclarecem como calibrar o plano antes de produzir e preservar as citações ao atualizar uma explicação.

## [0.0.76] - 2026-09-16

### Melhorado

- Configurações reúne o endereço e as etapas para conectar um assistente por MCP, inclusive antes do login; Actions continua disponível.

### Corrigido

- a reconciliação de uma explicação permanece válida quando o banco apenas reorganiza os campos do conteúdo salvo; explicações reconciliadas anteriormente devem ter a declaração renovada uma vez;
- leituras por continuação aceitam objetos com os mesmos dados em outra ordem de campos e distinguem alteração dos argumentos de mudança da revisão do curso.

## [0.0.75] - 2026-09-16

### Melhorado

- citações conservam o trecho e a passagem que sustentam o conteúdo; a mesma fonte e o mesmo PDF podem ser usados em vários pontos sem duplicação do arquivo;
- uma observação pode abranger explicações e unidades, com comparação entre a base anterior e o conteúdo vigente, aprovação parcial e encerramento explícito sem alteração;
- a inspeção por IA fica vinculada ao conteúdo e às fontes examinados, separada da revisão humana e das intervenções editoriais;
- a produção verifica conjuntamente repertório, vínculos, formas explicativas, componentes e cobertura, e permite continuar a mesma parte sem substituir as unidades omitidas;
- novas práticas usam respostas avaliáveis e feedback disponível sem conexão; respostas abertas de cursos anteriores continuam legíveis;
- a versão 0.0.74 recebe um aviso para atualizar antes de continuar a autoria, preservando a sessão, os rascunhos e o estudo já salvo sem conexão;
- links de conteúdo, observações, fontes e configurações abrem o objeto correspondente, com recuperação explícita quando ele não está disponível.

## [0.0.74] - 2026-09-14

### Corrigido

- a gravação do mapa curricular confirma o resultado sem devolver o planejamento inteiro; uma consulta resumida permite recuperar a referência vigente quando a resposta se perde;
- consultas de planejamento e retomadas por parte ou microssequência respeitam o foco, e leituras extensas usam trechos menores, preservando o conteúdo integral por continuação em MCP e Actions.

## [0.0.73] - 2026-09-13

### Melhorado

- títulos, rótulos, valores e informações de apoio seguem uma hierarquia visual mais consistente em Planejamento, configurações, fontes e ferramentas de estudo;
- o Planejamento apresenta objetivos e aprovação com menos texto de bastidor e mostra a organização da produção somente quando há partes;
- os controles de visualização e edição ficam centralizados; a assistência de IA usa o ícone de estrelinhas;
- fontes usam a linguagem de documentos, com ações compactas e contornos de foco inteiros;
- mensagens de envio, sucesso e recuperação conservam o espaço dos painéis; atualizações de documentos preservam a posição, o foco e a seleção do campo em edição.

## [0.0.72] - 2026-09-12

### Corrigido

- a Action de publicação orienta o envio da confirmação quando a pessoa pede para tornar o curso público; argumentos obrigatórios ausentes são identificados pelo nome, permitindo corrigir a chamada sem confundir a tarefa com uma operação indisponível.

## [0.0.71] - 2026-09-12

### Corrigido

- publicar um curso disponibiliza seus arquivos por padrão na interface, MCP e Actions, preservando restrições explícitas de curso, fonte e arquivo;
- uma mudança concorrente de revisão durante a publicação é relida e repetida uma vez, preservando a escolha solicitada sem anunciar sucesso quando a gravação não for confirmada.

## [0.0.70] - 2026-09-12

### Corrigido

- a correção de uma explicação ou unidade substitui a lista de referências quando ela é fornecida explicitamente, permitindo retirar vínculos duplicados sem excluir a obra ou o arquivo; quando a lista não é enviada, as referências existentes são preservadas.
- a integração local serve funções de uma cópia privada verificada, evitando reinícios provocados por eventos do diretório de trabalho durante os testes.

## [0.0.69] - 2026-09-12

### Corrigido

- o início de mapas extensos por Actions e MCP permite salvar primeiro o contexto e continuar por ramos, preservando os textos e o planejamento existente;
- os links retornados após salvar explicações abrem o conteúdo de cada microssequência, inclusive antes da produção de unidades;
- a explicação, os detalhes e os painéis de autoria conservam a largura de celular, agrupam as ações por ícones e distinguem o contexto autoral do conteúdo editável; revisar uma unidade abre sua declaração sem duplicar o conteúdo;
- as referências usam apresentação acadêmica, com cadastro e edição dos dados bibliográficos e vínculo aos trechos que sustentam; citações junto ao texto levam à referência e permitem retornar à ocorrência;
- as referências abrem a fonte por hiperlinks; PDFs com localização textual podem abrir no trecho usado, com destaque no leitor compatível;
- observações podem ser acrescentadas diretamente no Conteúdo a uma ou mais unidades selecionadas, mantendo a fila persistente de cada objeto;
- a revisão autoral é independente do acesso ao conteúdo salvo; acrescentar requisitos e análise para as práticas preserva a revisão da explicação quando seu conteúdo e suas fontes continuam iguais, enquanto alterações materiais desatualizam as marcas pertinentes;
- a prévia de lacunas permite escolher ou digitar respostas e conferir o resultado sem registrar progresso de estudo; a edição manual inclui respostas, alternativas e rótulos, preservando seus vínculos com o conteúdo;
- a lista de microssequências mantém títulos e ações alinhados, com quebra natural de linhas;
- as orientações dos canais apresentam uma explicação completa compartilhada pela microssequência e unidades como episódios instrucionais; comentários de resposta ficam distintos dessa base, e o debate permanece na conversa;
- explicações defensivas foram reescritas como relações verificáveis, preservando
  as distinções necessárias entre propriedades técnicas, avaliação educacional e
  evidência de pesquisa.

### Alterado

- a documentação passa a construir cada assunto desde o problema e as relações
  necessárias, inclusive nos capítulos técnicos e acadêmicos, antes de introduzir
  contratos ou terminologia especializada;
- textos narrativos apresentam hierarquias pelo alcance e usam poucos exemplos
  representativos; inventários completos permanecem nas referências em que cada
  item precisa ser consultado.

## [0.0.68] - 2026-09-09

### Adicionado

- Explicação como base explicativa salva da microssequência, desenvolvida e
  revisada antes das unidades quando necessário, com fontes e desenho no contexto;
- fila durável de observações por Explicação e unidade, com entradas identificadas
  e versionadas; a correção confirmada por releitura consome apenas as versões atendidas;
- Configurações com os mesmos quatro grupos em Estudo e Autoria: Conta, Aparência,
  Sincronização e dados deste dispositivo, e Preferências de autoria;
- preferências pessoais de foco, cadência, pontos de revisão e diálogo, consultadas
  pelos canais sem alterar retroativamente cursos ou configurações aplicadas;
- catálogo contextual 4.0.0 com 54 tarefas de autoria em MCP e Actions, incluindo
  estrutura curricular, perfis, fontes, acesso e declaração humana expressa de revisão;
  Actions apresenta essas tarefas em 30 operações tipadas.

### Alterado

- aprovação do mapa referencia a versão persistida e inspecionada; planejamento,
  conteúdo e parâmetros são acessíveis no contexto do curso, ramo ou microssequência;
- cada Explicação e unidade tem declaração reversível de revisão vinculada ao
  conteúdo salvo; editar registra intervenção, e mudança material desatualiza a marca;
- acesso e revisão são independentes: conteúdo completo salvo pode ser estudado
  por quem tem acesso, salvo política expressa de somente conteúdo revisado;
- operações de estrutura preservam descendentes, fontes e proveniência;
  duplicação não herda a declaração humana de revisão nem o progresso pessoal;
- referências integram o corpo da leitura, com citações que levam à bibliografia
  e permitem retornar à ocorrência, preservando localizações e acesso autorizado.

### Corrigido

- consultas de uma microssequência incluem as observações da Explicação mesmo
  antes de existirem unidades de estudo;
- unidades com calibração contextual pendente recebem orientação para completá-la,
  preservando as condições fixadas pela autoria;
- tarefas agrupadas das Actions apresentam seus argumentos tipados ao cliente,
  conservando os campos e requisitos próprios de cada tarefa;
- salvar uma edição manual atualiza imediatamente a revisão e a autoria conforme
  o conteúdo relido; metadados sem confirmação permanecem desconhecidos;
- respostas tardias preservam objeto, foco e rascunhos, incluindo dados de conta,
  fontes e controles contextuais de autoria;
- correções com resposta perdida conservam a identidade da tentativa e reconciliam
  conteúdo e fila antes da retomada; observações editadas ou não atendidas permanecem pendentes;
- componentes didáticos e controles de prática conservam texto e notações em telas
  estreitas; diagramas, gráficos e pacotes usam espaço e rolagem para manter a leitura.

### Atualização e limites

- a atualização preserva o conteúdo e o progresso existentes, sem atribuir revisão
  humana ao acervo que não a possui;
- para continuar a autoria pelo ChatGPT, atualize a configuração de Actions ou
  reconecte o MCP e retome em uma conversa nova com o contrato atual;
- no Android, instale o APK sobre a versão existente para conservar dados locais;
  consultas a arquivos externos continuam dependendo de conexão e acesso autorizado;
- registros de revisão, parâmetros e análises descrevem decisões e conteúdo;
  não constituem medida de aprendizagem ou prova de eficácia pedagógica.

## [0.0.67] - 2026-09-07

### Adicionado

- Explicação compartilhada por microssequência, planejada na Autoria e acessível
  durante qualquer unidade, inclusive prática, sem gerar texto ao abrir;
- inspeção conjunta de Explicação, unidades, respostas, feedback e fontes,
  com declaração humana sobre o conteúdo revisado antes de sua distribuição;
- fontes e ocorrências literais da Explicação disponíveis na inspeção, no Estudo
  e na exportação autoral, com localização de blocos distintos mesmo quando o texto se repete.

### Corrigido

- preparo de materialização extenso pode ser percorrido integralmente pelos canais
  externos; leitura, produção e correção preservam o apoio compartilhado e suas fontes;
- apoio, fontes e navegação conservam a origem, o foco e a resposta pendente;
  conteúdo ampliado e tabelas permanecem alcançáveis por rolagem;
- Parâmetros distinguem configuração atual, valor aplicado na produção e efeito
  futuro, sem rematerialização silenciosa; diagramas distinguem hub e repetidor.

### Atualização e limites

- cursos anteriores conservam conteúdo e progresso; ausência de Explicação ou de
  revisão registrada é indicada, sem reescrita nem aprovação automática do acervo;
- novo conteúdo produzido com auxílio de IA permanece rascunho inspecionável até
  a decisão humana; aprovar o mapa não aprova o texto que ainda será produzido;
- a cópia local preserva apoio e referências; abrir um PDF externo ainda depende
  de conexão e de acesso autorizado ao arquivo;
- a entrega prepara e verifica o APK antes do corte, conserva a release em rascunho
  durante as provas hospedadas e confere os mesmos bytes antes da publicação;
- instale o APK sobre a versão existente para preservar dados locais. Os fundamentos
  pedagógicos documentados não constituem prova de eficácia desta interface.

## [0.0.66] - 2026-09-07

### Corrigido

- atualização de cursos preserva a unidade aberta, os rascunhos e a preferência
  de sincronização manual; reconexão, serviço indisponível e conflito têm estados distintos;
- conflitos de revisão deixam de provocar tentativas indefinidas no serviço;
  a leitura de Estudo preserva a cobertura e as dependências aceitas pela Autoria;
- exportação de autoria preserva as declarações atuais das práticas, incluindo
  a operação avaliada em cada oportunidade;
- Observações conservam foco e controles acessíveis, sem avisos cobrindo a interação;
- detalhes e Parâmetros preservam a origem ao voltar; planejamento apresenta
  estrutura e cobertura, com explicações disponíveis no contexto;
- visualização múltipla e seleção para operações em lote têm comandos distintos;
  a edição pode focalizar uma unidade conservando os demais rascunhos.

### Alterado

- caminhos de execução substituídos foram retirados; a atualização do armazenamento
  local preserva intenções, cópias e recuperação de rascunhos;
- a entrega Android verifica a conservação da aparência escolhida na versão anterior,
  além da assinatura e da correspondência dos arquivos publicados.

### Atualização

- no Android, instale o APK sobre a versão existente para conservar os dados locais;
- a sincronização manual continua dependendo de comando explícito para atualizar
  conteúdo e enviar alterações pendentes.

## [0.0.65] - 2026-09-05

### Adicionado

- estudo de cursos públicos sem conta, identificador pessoal e compartilhamento
  com confirmação da pessoa e autorização própria para arquivos;
- cópias privadas independentes, com conteúdo, planejamento, parâmetros e arquivos,
  mediante permissão do proprietário; acessos e estado pessoal ficam na origem;
- parâmetros por escopo com herança, escolhas automáticas ou fixas e perfis de
  autoria reutilizáveis, preservando condições de pesquisa;
- fontes com dados bibliográficos, referências manuais ou formatadas, citações
  numéricas e vínculos com trechos e localizações no documento;
- ferramentas contextuais de áudio, calculadora, gramática, dicionário e leitura;
  áudio por voz do dispositivo ou arquivo WAV/MP3, com consentimento para serviço remoto;
- comparação de cursos e exportação de conteúdo e análise em JSON;
- sincronização manual ou automática e incorporação explícita do progresso sem conta.

### Alterado

- Autoria organizada por tarefa, com inspeção, mapa curricular, lotes, revisão e
  edição contextual, mantendo os níveis de Estudo;
- identidade visual compacta, títulos moderados, explicações auxiliares discretas,
  quadros estáveis e controles equivalentes alinhados entre telas;
- MCP e Actions compartilham leituras paginadas e fragmentos literais, preservando
  contexto e conteúdo sem impor resumos ao material didático;
- componentes didáticos delegam validação, edição e interação aos próprios contratos;
- publicação coordenada de site e APK assinado a partir da candidata integral validada.

### Corrigido

- rascunhos, pedidos interrompidos e cópias preservam identidade ao recuperar uma
  resposta perdida, evitando duplicação e substituição silenciosa;
- remoção de arquivos considera todos os vínculos e cópias antes de apagar os bytes;
- migrações preservam dados úteis e desenho aplicado ao retirar caminhos substituídos.

### Atualização

- no Android, instale o APK sobre a versão existente para conservar os dados locais;
- para continuar a autoria pelo ChatGPT, reconecte o MCP ou atualize as Actions e
  abra uma conversa nova;
- métricas descrevem o conteúdo e as decisões de autoria; não medem aprendizagem
  nem comprovam equivalência semântica entre cursos.

## [0.0.64] - 2026-09-04

### Corrigido

- textos públicos e documentação usam substantivos curriculares comuns segundo
  a capitalização natural do português, preservando maiúsculas apenas no início
  de frases, itens visuais e nomes reais de superfícies.

## [0.0.63] - 2026-09-04

### Corrigido

- falhas transitórias de MCP e Actions informam somente o impacto e a retomada
  segura, sem expor causas, códigos ou mecanismos de transporte;
- a orientação curta da autoria reforça retomada silenciosa e linguagem pública
  natural sem ampliar o prompt nem o catálogo de tarefas.

## [0.0.62] - 2026-09-04

### Corrigido

- quando uma fala aprova o mapa e pede o primeiro lote, a aprovação exata é
  registrada antes de apresentar a progressão focal, sem salvar o lote antes da
  confirmação correspondente;
- valores categóricos de analytics aparecem em português humano, preservando os
  valores técnicos apenas no contrato interno.

## [0.0.61] - 2026-09-04

### Corrigido

- a materialização registra, na mesma passagem, cobertura efetiva, configuração
  aplicada, novidade, uso, retomada, explicações e prática de cada unidade;
- condições fixadas pela autoria ou pesquisa continuam prevalecendo sobre a
  calibração automática de novas unidades, sem etapa ou entidade adicional.

## [0.0.60] - 2026-09-03

### Corrigido

- a calibração automática de cada unidade nova integra a própria materialização,
  sem uma etapa persistente separada nem exposição de parâmetros, contagens e
  decisões editoriais rotineiras no chat;
- condições deliberadamente fixadas pela autoria ou pela pesquisa continuam
  inspecionáveis e comparáveis.

## [0.0.59] - 2026-09-03

### Adicionado

- resposta aberta genuína para explicações, justificativas e previsões do
  estudante, sem simular correção semântica automática.

### Corrigido

- links da conversa abrem diretamente o contexto correspondente no AraLearn;
- analytics contabilizam práticas pelos componentes efetivamente usados e
  preservam o recorte e a revisão em links compartilháveis;
- fontes não conferidas permanecem pendentes de verificação, sem localização
  bibliográfica inventada, e a interface flexiona corretamente o singular;
- falhas de serviços externos são apresentadas no contexto da ação, sem expor
  mensagens técnicas ou nomes internos para a pessoa autora ou estudante.

## [0.0.58] - 2026-09-03

### Corrigido

- orientações e falhas de autoria usam linguagem declarativa e humana, sem
  induzir aprovação, expor maquinaria ou transformar o mapa global em
  estatísticas estruturais no chat.

## [0.0.57] - 2026-09-03

### Alterado

- a autoria começa por um mapa curricular global completo e inspecionável de
  módulos, lições e microssequências; partes existem somente como lotes de
  produção incremental;
- cada aprovação se limita às decisões efetivamente apresentadas, com sínteses
  curtas no chat e detalhes pedagógicos acessíveis no AraLearn;
- o repertório acumulado distingue ideias introduzidas, utilizadas e retomadas,
  orienta dependências e limita apenas a novidade semântica de unidades
  expositivas;
- a materialização favorece percursos autocontidos, focalizados e conectados,
  com componentes e práticas escolhidos por função didática;
- parâmetros pedagógicos e editoriais aceitam calibração contextual automática
  por microssequência ou unidade de estudo, preservando condições fixadas pela
  pessoa autora ou pela pesquisa;
- analytics permitem comparar desenhos por configuração aplicada, repertório,
  representações, práticas, fontes e intervenções humanas explícitas;
- fontes distinguem escopo curricular, evidência de avaliação e sustentação
  técnica ou conceitual.

### Corrigido

- cobertura obrigatória passa a exigir desenvolvimento efetivo nas unidades de
  estudo, e não apenas presença no planejamento;
- conversa, interface e contratos públicos deixam de expor nomes do metamodelo,
  contagens e detalhes técnicos que não ajudam a decisão autoral.

## [0.0.56] - 2026-09-03

### Corrigido

- a incorporação de PDF distingue no contrato a criação de uma Fonte da
  anexação a uma Fonte existente e exige exatamente um desses destinos;
- a confirmação pós-gravação relê a Fonte pelo identificador interno efetivamente
  persistido, sem falhar quando existem títulos homônimos.

## [0.0.55] - 2026-09-03

### Corrigido

- a anexação de PDF aceita o host regional exato realmente entregue pelo
  ChatGPT, com a mesma validação estrita em MCP e Actions, sem liberar contas
  arbitrárias do Azure Blob.

## [0.0.54] - 2026-09-03

### Corrigido

- a incorporação de PDF confirma Fonte e vínculo como uma única revisão do
  Curso, conserva o CAS até o commit e não induz repetição depois de uma
  gravação potencialmente concluída;
- o MCP recebe o objeto oficial do arquivo anexado e `manter_fonte` permite
  retirar os PDFs preservando a Fonte ou retirar a própria Fonte com seus PDFs;
- o ciclo de Storage serializa vínculo e exclusão pelo objeto exato e permite
  concluir uma retirada física interrompida sem ampliar o alvo da limpeza.

## [0.0.53] - 2026-09-02

### Corrigido

- o catálogo MCP anuncia o descritor oficial completo de arquivos para
  `incorporar_pdf_como_fonte`, permitindo que o ChatGPT entregue o PDF anexado
  sem expor ou aceitar caminhos locais;
- a versão e o fingerprint do catálogo mudam para invalidar o snapshot de
  ferramentas anterior após **Refresh / Scan Tools**.

## [0.0.52] - 2026-09-02

### Corrigido

- OAuth de Actions aceita os dois hosts oficiais do ChatGPT, registra o
  callback real comprovado pela troca de código e mantém erros OAuth separados
  de comandos de Curso;
- validação de implantação cobre ambas as origens exatas sem restaurar
  ferramentas ou templates MCP antigos.

## [0.0.51] - 2026-09-02

### Corrigido

- Analytics conta o teto de novas AnalysisUnits somente nas StudyUnits
  expositivas ou mistas, sem tratar prática como aplicação do teto nem como
  condição ausente.

## [0.0.50] - 2026-09-02

### Corrigido

- Observações individuais e em lote passam a receber, conter e devolver o foco
  e fecham por `Escape` sem perder a seleção;
- parâmetros de StudyUnit atravessam todas as fronteiras do cliente e da API, e
  a navegação dos escopos usa rótulos consistentes;
- Planejamento continua legível depois de revisões que deixam intervalos nas
  posições internas do inventário, projetando ordinais humanos correntes;
- correções focais por GPT preservam a aplicação pedagógica vigente quando a
  função da StudyUnit não muda; redistribuição de teoria e prática continua
  exigindo rematerialização da Parte.

## [0.0.49] - 2026-09-02

### Corrigido

- navegação, deep links e histórico da Autoria passam a reler a revisão vigente
  e preservam objeto, contexto e foco, inclusive na última StudyUnit;
- parâmetros focais, Analytics e respostas esperadas de práticas ficam
  inspecionáveis sem expor infraestrutura nem confundir estado de exercício com
  gabarito;
- seleção de componentes passa a obedecer função, papel, lugar, estrutura e
  operação didática antes de coincidências lexicais.

### Alterado

- geração orienta prática e consolidação perto do bloco de novidades que elas
  exercitam, preservando mínimos, variação e inventário semântico;
- MCP e Actions recebem schemas integrais de StudyUnit e o contrato exato do
  componente escolhido; o OAuth de Actions exige a origem canônica atual.

## [0.0.48] - 2026-09-02

### Alterado

- a Autoria passa a planejar uma Parte por vez e mantém uma StudyUnit principal
  em foco, com acesso rápido a qualquer ponto do Curso;
- AnalysisUnits passam a representar novidades semanticamente independentes, e
  o teto de novidade distribui o mesmo inventário por mais Units sem comprimir
  conteúdo necessário;
- parâmetros pedagógicos e editoriais funcionam nos escopos de Curso,
  Microssequência e StudyUnit, com prática e representações governadas pela
  função instrucional;
- Fontes, Observações individuais ou em lote, revisão contextual e Analytics
  quantitativo ficam acessíveis no contexto da StudyUnit;
- MCP e Actions compartilham dezesseis tarefas humanas e respostas curtas, sem
  expor a maquinaria interna de gravação.

### Removido

- superfícies e infraestrutura substituídas de auditoria, variantes, histórico
  de materialização e planejamento paralelo, preservando os Cursos, Fontes,
  PDFs, Observações e configurações úteis na atualização.

## [0.0.47] - 2026-08-31

### Corrigido

- a materialização por Actions mantém `resultFacts` em uma forma convencional,
  com resumo, avisos e observações opcionais, sem exigir controle contábil do
  modelo para concluir as etapas;
- a Fonte passa a permanecer independente de seu acesso PDF: remover o arquivo
  preserva identidade, citação, Âncoras e vínculos pedagógicos, revoga novos
  downloads e libera a quota visível;
- a reanexação restaura o acesso somente depois da operação concluída, inclusive
  para o mesmo arquivo, sem reativar prematuramente vínculos removidos;
- Actions e MCP resolvem as identidades técnicas necessárias para remover ou
  reanexar o PDF a partir da Fonte escolhida pela pessoa.

## [0.0.46] - 2026-08-30

### Corrigido

- o MCP passa a oferecer `add_part` como projeção dedicada e sem campo de
  identidade; o servidor converte a chamada para a alteração canônica, gera a
  identidade e preserva CAS e idempotência;
- `alterarCurso` deixa de anunciar a variante concorrente de criação de Parte,
  mas continua aceitando o formato canônico anterior para compatibilidade;
- `tools/list`, `resources/list` e `resources/read` aceitam `_meta` no formato
  previsto pelo protocolo MCP, sem deixar de rejeitar campos desconhecidos ou
  metadados malformados;
- Actions usa um envelope com exatamente um de `existingSource`, `newSource`
  ou `revisedSource`, e o MCP usa três variantes fechadas; em ambos, a criação
  bibliográfica mínima não oferece identidade, revisão nem estados operacionais
  para o modelo preencher;
- o AraLearn gera a identidade e aplica defaults seguros de tipo, origem,
  disponibilidade, verificação e visibilidade, enquanto o runtime preserva a
  forma 1.x anterior para retries e clientes em cache;
- a projeção conversacional passa a ter versão, fingerprint, snapshot e
  cabeçalho próprios, permitindo distinguir cache de discovery do contrato
  canônico aceito pelo runtime.

## [0.0.45] - 2026-08-29

### Corrigido

- a projeção OpenAPI de Actions permanece completa quando o editor do GPT
  expande o documento importado, preservando as nove operações até `add_part`;
- a validação de release passa a rejeitar o OpenAPI antes que sua representação
  formatada alcance o limite do editor.

## [0.0.44] - 2026-08-29

### Alterado

- a camada confiável comum a MCP e Actions passa a gerar identidades estáveis
  para entidades novas, sem pedir UUID à pessoa ou depender de identificador
  inventado pelo modelo;
- Actions publica uma projeção dedicada para criar Parte e mantém IDs técnicos
  fora das projeções de criação de Parte e item formal do plano;
- a descoberta de Actions oferece `incorporarPdfComoFonte` com o binding oficial
  de arquivo e deixa de anunciar o comando legado que pressupõe metadados do
  Storage.

### Corrigido

- a ingestão de PDF pela superfície conversacional percorre o binding público,
  autorização, validação, RLS, PostgreSQL e Storage antes de confirmar a Fonte;
- retries de criação preservam o mesmo payload, CAS e idempotência, inclusive
  para Partes, itens do plano, Fontes, Âncoras e demais entidades autorais;
- retries de ingestão já confirmada deixam de depender da URL temporária,
  revalidam propriedade e Storage e recusam outro arquivo sob o mesmo pedido;
- relações entre Microssequências novas do mesmo lote usam índices locais sem
  exigir que o modelo invente identidades técnicas;
- a regressão de retomada abre outro cliente, localiza o Curso apenas pelo
  título e recupera Parte, Fonte, PDF e Âncora persistidos.

## [0.0.43] - 2026-08-29

### Adicionado

- PDFs recebidos por MCP ou Actions podem ser incorporados com segurança como
  Fontes persistentes do Curso quando a intenção é inequívoca;
- a retomada em outra sessão recupera Fontes, revisões, Âncoras e o PDF exato
  sem exigir novo envio do arquivo.

### Alterado

- a conversa autoral retoma o Curso pelo título e apresenta estado, pendências
  e próxima decisão em linguagem humana, mantendo revisões, CAS, identificadores
  e hashes somente no estado estruturado necessário;
- anexos ambíguos ou declarados temporários não são persistidos sem confirmação.

### Corrigido

- erros de upload, limite, acesso e concorrência deixam de produzir confirmação
  indevida de escrita;
- MCP, Actions, aplicação web e Android passam a compartilhar o contrato de
  ingestão e retomada de Fontes da revisão hospedada `20260829205000`.

## [0.0.38] - 2026-08-27

### Corrigido

- `add_plan_item` e `update_plan_item` passam a ser publicados como projeções
  dedicadas de Actions, com os campos obrigatórios preservados diretamente no
  objeto importado pelo ChatGPT;
- a verificação do site publicado passa a conferir também essas projeções de
  transporte, sem alterar o protocolo público v1 nem o MCP.

## [0.0.37] - 2026-08-27

### Corrigido

- `add_plan_item` preserva no OpenAPI final os campos obrigatórios da variante,
  inclusive `sourceLinks`, e grava os três tipos de item do plano pela Action;
- payload inválido de item do plano retorna o erro público correspondente, sem
  ser mascarado como `internal_error` antes do acesso ao banco.

## [0.0.36] - 2026-08-27

### Alterado

- a projeção de Actions apresenta raízes e comandos na forma efetivamente
  preservada pelo importador do ChatGPT, sem alterar o protocolo público v1;
- posições de Partes documentam o índice zero-based no contrato público.

### Corrigido

- o GPT volta a receber os campos de revisão e os comandos completos de
  planejamento em `lerCurso` e `alterarCurso`;
- uma posição impossível no plano retorna o erro canônico de entrada, sem ser
  mascarada como falha interna transitória.

## [0.0.35] - 2026-08-27

### Alterado

- MCP e Actions passam a derivar de um protocolo público de Autoria estável,
  versionado e identificável no ambiente publicado;
- o contrato de Actions explicita as variantes de planejamento, desenho,
  Fontes, Observações, auditoria, variantes e materialização;
- a Autoria preserva o Curso visível enquanto sincroniza e apresenta o estado
  da nuvem pela mesma gramática compacta de Estudo.

### Corrigido

- a atualização do plano instrucional e a criação de Partes voltam a funcionar
  pelo ChatGPT com revisão otimista e idempotência;
- a sincronização ao recuperar foco deixa de desmontar ou piscar a tela de
  Planejamento;
- a publicação bloqueia contratos MCP, Actions ou OpenAPI defasados.

## [0.0.34] - 2026-08-27

### Alterado

- Autoria mantém uma faixa curricular compacta e fixa enquanto a sequência de
  Unidades rola, com localização por Curso, Módulo, Lição, Microssequência,
  título, conteúdo ou número;
- Observações e decisões de desenho aparecem no próprio card e permanecem
  disponíveis a MCP e Actions para auditoria, discussão e reparo aprovado;
- Visão geral, Parâmetros, Fontes, Revisão, Variantes e Pesquisa adotam a mesma
  densidade, geometria e divulgação progressiva de Estudo.

### Corrigido

- Cursos extensos abrem qualquer Unidade com sua vizinhança curricular sem
  manter mais de 36 cards no documento;
- o localizador numérico preserva a ordem canônica do Curso mesmo quando os
  níveis estruturais não expõem posição no Course Document;
- retorno, foco, rolagem e marcadores são atualizados após edição, Observação,
  MCP ou Actions sem recompor a tela nem deslocar controles estáveis;
- foi removido o compositor paralelo de pedidos para o ChatGPT: a colaboração
  agora usa os registros persistidos e os contratos reais de MCP ou Actions.

## [0.0.33] - 2026-08-26

### Alterado

- Estudo e Autoria compartilham uma gramática visual icon-first, com títulos
  centralizados, ações quadradas e folhas de geometria estável e rolagem
  interna;
- a Autoria apresenta o conteúdo real das Unidades em sequência curricular e
  mantém edição, Observações, Fontes, auditoria e ChatGPT no contexto do alvo;
- a Assistência por IA sustenta conversa multiturmo e só gera e aplica uma
  proposta ao rascunho depois de **Aceitar e aplicar**.

### Corrigido

- a entrada única do Curso passa pelos Módulos, o avanço do Runtime responde
  imediatamente e o estado de sincronização se atualiza sem deslocar o card;
- Observações, Fontes, Conta e Assistência por IA removem texto de bastidor,
  preservam foco e mantêm seus controles dentro da mesma geometria;
- menus e ações da Autoria permanecem operáveis sobre Cursos extensos, com
  retorno ao card e foco exatos mesmo depois de abrir uma folha contextual;
- a cache de Observações compara consultas canonizadas e preserva a fila local
  ao reconstruir dados incompatíveis.

### Desempenho

- o salto para uma Unidade distante resolve o alvo uma vez e faz uma única
  leitura ancorada, sem percorrer dezenas de páginas intermediárias.

## [0.0.32] - 2026-08-26

### Corrigido

- Autoria abre diretamente a inspeção contínua das Unidades de estudo, mostra
  seu conteúdo completo e oferece ações nomeadas para editar, observar,
  auditar e acompanhar a materialização no contexto certo;
- a entrada única **Abrir** passa sempre pelos Módulos, e o avanço entre
  Unidades confirma primeiro a gravação local sem ficar bloqueado pelo envio
  remoto;
- a Assistência por IA usa uma folha estável e rolável, preserva a mensagem ao
  pedir configuração e apresenta somente contexto útil à pessoa;
- o OpenAPI de Actions acompanha o site publicado e é verificado com sua
  versão, endpoint e cinco operações canônicas.

### Desempenho

- a persistência pessoal separa avanço local e sincronização remota sem perder
  mutações concorrentes ou restaurar cache revogado;
- as políticas de acesso aos Cursos calculam a identidade uma vez por consulta,
  e as provas de concorrência aceitam somente a stack Supabase local.

## [0.0.31] - 2026-08-26

### Adicionado

- a Autoria permite inspecionar imediatamente o conteúdo produzido, registrar
  Observações no próprio contexto e acompanhar desenho, Fontes, parâmetros,
  achados, correções e verificações sem expor contratos internos;
- MCP e Actions operam o mesmo Curso vivo, incluindo Observações, produção,
  auditoria, reparo aprovado e rastreabilidade das decisões de desenho;
- a Assistência por IA em Estudo oferece conversa contextual com OpenAI,
  Gemini ou DeepSeek, usando uma chave efêmera mantida somente na sessão.

### Alterado

- Estudo usa **Voltar** e **Home** como navegação cotidiana e preserva origem,
  rolagem e foco ao alternar modos ou retornar à leitura;
- Autoria organiza tarefas e detalhes por divulgação progressiva, mantém um
  único fluxo de rolagem e carrega inspeções extensas sob demanda;
- parâmetros pedagógicos distinguem herança, decisão automática justificada e
  decisão explícita, além de separar o desenho vigente daquele aplicado à
  versão materializada.

### Corrigido

- folhas, diálogos, retornos contextuais e ações móveis preservam foco, toque,
  estabilidade geométrica e legibilidade entre 360 px e desktop;
- verificação de reparos coordena Observações relacionadas somente depois de
  conferir o conteúdo resultante e mantém proveniência e intenção didática.

## [0.0.30] - 2026-08-24

### Alterado

- Estudo recupera a navegação compacta entre Curso, Módulo, Lição,
  Microssequência e Unidade, com voltar, subir e retomar preservando contexto;
- a edição autorizada fica disponível nos níveis do Curso correspondentes, e
  Visualizar, Editar e Assistência por IA compartilham o mesmo alvo quando
  aplicável;
- Autoria passa a começar por uma Visão geral organizada pelas tarefas de quem
  cria: Planejamento, Conteúdo, Parâmetros e componentes, Fontes, Revisão,
  Variantes e pesquisa e Pessoas e acesso;
- Partes mostram o histórico completo das materializações realizadas pelo
  Aplicativo, MCP ou Actions, incluindo etapas, resultados e retorno aos objetos
  produzidos;
- README e guias passam a ensinar as jornadas correntes sem perder o
  aprofundamento técnico e acadêmico.

### Corrigido

- barras superiores, textos extensos, foco, alvos de toque e reflow permanecem
  utilizáveis em telas móveis e desktop;
- os rótulos visíveis e acessíveis usam **Assistência por IA**, e a área
  **Conteúdo** deixa de expor nomes da antiga divisão interna da Autoria.

## [0.0.29] - 2026-08-24

### Alterado

- instalações novas e atualizações passam a conservar somente o modelo
  corrente de Curso, sem estruturas anteriores concorrendo com Estudo,
  Autoria, Pesquisa ou integrações.

### Corrigido

- Actions/OpenAPI resolve a identidade pelo contrato próprio e não depende do
  resolvedor OAuth do MCP.

## [0.0.28] - 2026-08-24

### Adicionado

- Estudo apresenta o percurso completo de Curso, Módulo, Lição,
  Microssequência e Unidade, com retorno previsível, progresso, Observações e
  continuidade entre dispositivo e servidor;
- a Unidade oferece Visualizar, Editar e Assistência por API como modos irmãos
  sobre o mesmo alvo, inclusive com criação segura de cópia pessoal;
- a Assistência por API funciona como sessão contextual: conversa sobre o
  plano, pede confirmação, descobre contratos didáticos exatos e só aplica uma
  proposta depois de validá-la no renderer real;
- Autoria reúne planejamento, materialização, parâmetros, Fontes e PDFs,
  inspeção, auditoria e correção, variantes, pesquisa e gestão de pessoas;
- GPTs personalizados podem usar as cinco operações autorais por Actions e
  OpenAPI, como integração distinta do MCP;
- identidades administrativas autorizadas dispõem de inventário e manutenção
  operacional pela interface.

### Alterado

- a Home distingue Estudo de Autoria, expõe as ações de ciclo de vida de cada
  Curso e preserva dados locais como uma operação separada;
- a documentação pública passa a ensinar o produto corrente por jornadas,
  fundamentos, integrações, implantação e referências verificáveis.

### Corrigido

- propostas inválidas ou não renderizáveis da assistência deixam de poder
  substituir o conteúdo corrente;
- navegação, foco, área segura, textos extensos e menus mantêm o percurso de
  Estudo utilizável em telas móveis e desktop.

## [0.0.27] - 2026-08-21

### Alterado

- **Conta e aparência** separa o logout comum, a remoção dos dados locais da
  conta ativa, o logout com remoção local e a exclusão irreversível da conta;
- o catálogo público do MCP passa a cinco ferramentas autorais, enquanto
  Perfil e gestão de Pessoas permanecem exclusivos da aplicação autenticada;
- a autorização MCP usa somente `offline_access`, não emite `id_token` e
  apresenta aliases pareados ao recurso; a função de borda valida assinatura,
  sessão, cliente e consentimento vivos antes de executar uma ferramenta;
- o envio de PDF usa intenção privada de dez minutos e requisição autenticada,
  com limite de 20 MiB por arquivo, oito anexos por revisão de Fonte e 64 MiB
  de conteúdo único por Curso; o contrato v1 permanece apenas no download
  legado do Android 0.0.26;
- a limpeza diária passa a tratar, em lotes limitados, registros retirados,
  recibos, intenções de PDF e janelas de concessão, além de inventariar órfãos
  sem removê-los automaticamente.

### Corrigido

- projeções MCP, exportações de Observações, cargas enviadas ao provider, erros
  e registros operacionais deixam de expor campos que não pertencem ao caso de
  uso autorizado;
- a resposta imediata de concessão de acesso deixa de revelar se o e-mail
  possui conta ou se a relação mudou e passa a admitir dez tentativas por conta
  a cada dez minutos;
- logout e limpeza local distinguem dados já persistidos de alterações abertas
  somente no formulário; depois da confirmação remota, a exclusão da conta
  permanece terminal mesmo se outra aba bloquear a limpeza do dispositivo;
- o orçamento de PDFs considera conteúdo já vinculado, objetos físicos e
  intenções ainda válidas, sem cobrar duas vezes os mesmos bytes dentro do
  Curso.

## [0.0.26] - 2026-08-21

### Alterado

- o proprietário continua editando o Curso corrente; quem recebeu acesso direto
  pode editar uma Unidade no próprio Estudo, manualmente ou com a assistência
  complementar por API, e a primeira gravação com mudança material cria um
  Curso pessoal privado e mantém a pessoa na mesma Unidade;
- a cópia pessoal recebe a composição didática necessária, mas começa com
  planejamento, Fontes, PDFs, acessos, progresso e Observações próprios; o
  Curso compartilhado e os registros ligados a ele permanecem inalterados;
- a Home distingue **Compartilhado com você** de **Sua cópia**, sem mostrar
  identificadores, revisões ou detalhes de persistência.

### Corrigido

- abrir o editor, pedir uma prévia à assistência, cancelar, receber falha ou
  salvar conteúdo sem mudança não cria uma cópia pessoal;
- a primeira gravação conserva no IndexedDB um envelope delimitado e
  idempotente quando a conexão falha ou a resposta é ambígua; a reconexão
  repete o mesmo pedido, enquanto duas intenções concorrentes não criam duas
  cópias, e a confirmação continua reconciliável se o acesso à origem for
  revogado;
- a operação destinada à cópia pessoal permanece exclusiva da aplicação e não
  amplia as ferramentas autorais do MCP nem a autorização para alterar o Curso
  original;
- uma versão salva exibida enquanto os dados são atualizados deixa de ser
  anunciada como falta de conexão; **Sem conexão** fica reservado ao estado
  realmente offline.

## [0.0.25] - 2026-08-21

### Alterado

- a entrada de Estudo volta a apresentar um combobox de Curso e uma única
  prévia rica, com título, objetivo, relação de acesso, progresso, estrutura e
  disponibilidade neste dispositivo;
- **Começar**, **Continuar** e **Retomar** levam diretamente à primeira Unidade
  pendente ou à última posição válida, sem baixar a composição dos demais
  Cursos;
- a fila **Rever** fica recolhida depois da prévia e possui indicação visual,
  foco por teclado e itens limitados ao Curso selecionado.

### Corrigido

- a seleção e a posição de estudo sobrevivem a retorno, recarga e uso offline,
  sem deslocar a aba ativa quando outra aba muda de Curso;
- mudança de revisão, reconexão e revogação revalidam a cópia local, eliminam
  conteúdo inacessível e escolhem um Curso autorizado sem apagar a lista válida
  dos demais;
- troca de Curso limpa Fontes, observações e estado editorial contextuais, e o
  histórico manual permanece isolado mesmo quando dois Cursos reutilizam o
  identificador de uma Unidade;
- falhas ao entrar, abrir um item para rever ou zerar progresso aparecem na Home
  e devolvem o foco a um controle utilizável;
- a Home deixa de misturar o cartão de navegação com a antiga subseção de
  prévia; a composição final preserva uma coluna de até 430 px em 360, 390, 430
  e 1280 px, nos temas claro e escuro.

## [0.0.24] - 2026-08-20

### Alterado

- a versão 0.0.24 limita toda a Autoria a 430 px, inclusive em telas de
  1280 px, e distribui suas capacidades por quatro grupos progressivos em
  ícones: Curso, Revisar, Pesquisa e Pessoas;
- formulários preservam rascunho, seleção e foco ao atualizar dados, trocar de
  área ou reencontrar a aplicação, sem retirar o acesso aos controles
  avançados;
- a edição manual contextual volta a atuar nas folhas textuais que cada
  componente declara editáveis, tanto na Inspeção quanto em Estudo, usando a
  Unidade de estudo, o renderer, a validação e a autorização correntes;
- a assistência complementar por API usa, em produção, um relay local na porta
  4183, com a credencial fora do AraLearn; chamadas diretas a providers e entrada
  de chave aparecem somente no runtime explícito de desenvolvimento, com alerta;
- o pedido dessa assistência omite identidades internas, PDFs, Fontes e outras
  Unidades, leva apenas pedido, valores textuais editáveis, título, papel, tópicos
  e mensagens anteriores e mostra a sugestão no renderer antes de salvar;
- a resposta assistida usa `changes` esparso, com no máximo um caminho por
  pedido e até 8.000 tokens de saída; trechos acima de 6.000 caracteres por
  caminho ou 12.000 no contexto desabilitam a assistência com motivo acessível,
  sem retirar a edição manual;
- a interface reconcilia revisões recebidas depois de uma resposta ambígua e
  repete comandos de escrita com a mesma identidade, evitando duplicação de
  Cursos, Partes, Fontes, Âncoras, observações, variantes e rodadas de
  auditoria;
- o manifesto hospedado avança para `20260820224424`; a nova operação
  contextual registra origem manual ou por assistência, preserva a proveniência
  histórica somente quando o conjunto anterior é carregado sem alteração e
  exige promover banco e funções antes dos clientes.

### Corrigido

- confirmações da auditoria distinguem aplicação, reversão e descarte e
  permanecem acessíveis por teclado, toque, clique externo e tecla Esc;
- textos extensos, menus, barras de rolagem e áreas de toque permanecem
  utilizáveis entre 360 e 430 px e em telas de computador;
- um recibo 2xx de edição contextual promove imediatamente no IndexedDB o
  snapshot confirmado e o documento `course.v1` antes de invalidar as projeções,
  sem repetir a escrita e preservando progresso, Observações e posição; Estudo e
  Inspeção o leem sem rede, enquanto releitura igual o normaliza, revisão
  superior o substitui e logout, limpeza ou revogação purgam a cópia;
- a réplica IndexedDB acompanha também revisões observadas depois de alterações
  pelo MCP e rebasa as versões esperadas antes de outra edição contextual, sem
  perder seleção, progresso ou Observações;
- sair ou encerrar destrói a superfície ativa e cancela chamadas ao provider
  antes de apagar a sessão e fechar os armazenamentos; uma resposta tardia não
  restaura sobreposição, callback, configuração ou credencial.
- o relay do navegador classifica `127.0.0.1` e `localhost` como loopback e
  `10.0.2.2` como rede local; a classificação anterior bloqueava a chamada real
  ao endereço de loopback.

### Limites atuais

- o relay da assistência foi comprovado no ambiente HTTP local. O aplicativo
  Android usa uma ponte nativa fixa para não depender de uma chamada HTTPS para
  HTTP no WebView, sem relaxar `MIXED_CONTENT_NEVER_ALLOW`; Pages ainda precisa
  do ensaio real de acesso à rede local; o APK de release foi compilado e
  publicado, mas a paridade depende de sua instalação e do ensaio em dispositivo
  real.

## [0.0.23] - 2026-08-20

### Adicionado

- Autoria integrada ao próprio Curso, com planejamento instrucional, Partes
  retomáveis, parâmetros de desenho, inspeção paginada, auditoria e correções;
- Fontes versionadas, Âncoras exatas, relações de proveniência e PDFs privados
  com limites, deduplicação, exportação e acesso autorizado;
- Variantes comparáveis com diferenças declaradas e factuais, sem misturar a
  comparação técnica com inferência causal;
- área Pesquisa com sete conjuntos de fatos, filtros, paginação, métricas e
  exportações que preservam revisão, denominador e dados ausentes;
- perfil humano mínimo, avatar privado e acesso direto de outra pessoa ao
  Estudo, com as mesmas regras na interface e no MCP;
- recurso visual do MCP para inspecionar o Curso e seus componentes no cliente
  compatível.

### Alterado

- Estudo, Autoria, API e MCP passam a usar a mesma identidade e a mesma revisão
  de Curso, sem recipiente autoral intermediário;
- o catálogo de componentes didáticos mantém 32 contratos versionados, busca
  limitada e classificação explícita dos usos que exigem restrição;
- o corte hospedado valida a topologia real dos oito Cursos, aplica as
  migrações funcionais em uma transação e conserva cópia verificável antes da
  retirada física das estruturas substituídas;
- instalações Android 0.0.22 precisam ser atualizadas porque o contrato remoto
  substituído não permanece como camada de compatibilidade;
- a documentação pública foi reescrita como descrição corrente do produto, de
  seus fundamentos e de seus limites observáveis.

### Corrigido

- uma revisão remota inválida deixa a última cópia estudável disponível, mesmo
  depois de reiniciar o aplicativo;
- paginação, retorno de escopo, reconexão, foco, menus e mensagens da Autoria
  permanecem utilizáveis entre 360 e 430 px e em telas de computador;
- exclusão de conta remove avatares e PDFs dos Cursos próprios antes de apagar
  os vínculos relacionais e recusa a operação quando algum objeto permanece;
- URLs assinadas de PDFs usam a origem pública correta fora da rede interna do
  Supabase.

### Removido

- Workspaces, Actions, sincronização relacional e assistência por Card que não
  possuíam consumidor no produto corrente;
- adaptações silenciosas para contratos de autoria e estado pessoal que nunca
  foram publicados.

## [0.0.22] - 2026-08-18

### Corrigido

- o curso **Dataprev: Analista de Processamento** voltou a ser materializado a
  partir de uma nova revisão publicada no contrato canônico atual, sem alterar
  os identificadores usados pelo progresso dos estudantes;
- o curso **Microsoft Azure AI Fundamentals (AI-900)** também recebeu a revisão
  canônica que atualiza seus `relation_map` e `plane`, preservando integralmente
  suas identidades;
- a publicação do GitHub Pages tolera falhas transitórias de propagação sem
  esconder erros permanentes de conteúdo, MIME ou disponibilidade;
- a release Android reconhece a saída real do `apksigner`, deriva a identidade
  esperada do projeto e, no fluxo automático, só é publicada depois da
  validação bem-sucedida da revisão ainda corrente na `main`;
- o job do Supabase local limpa resíduos do runner e repete apenas a
  inicialização que pode sofrer colisão transitória de porta;
- os workflows usam as gerações correntes de checkout, Node e Java compatíveis
  com o runtime Node 24 dos runners do GitHub.

### Removido

- a adaptação em runtime de revisões publicadas antigas; os cursos ativos devem
  obedecer ao mesmo contrato canônico validado na autoria e na publicação.

## [0.0.21] - 2026-08-18

### Corrigido

- a release intermediária passou a reconhecer o certificado V2 emitido pelo
  `apksigner`, repetir o smoke do Pages durante a propagação e conservar a
  última réplica oficial válida quando uma revisão remota fosse incompatível.

## [0.0.20] - 2026-08-16

### Adicionado

- ciclo técnico de Autoria promovido: planejamento instrucional versionado,
  auditoria de conformidade, variantes experimentais, atribuição controlada e
  base de analytics preparada para coleta posterior;
- publicação coordenada de migrations e funções remotas da Autoria antes do
  lançamento do cliente correspondente.

### Corrigido

- validações, proveniência, currentness, paginação e isolamento de variantes
  foram reforçados no fluxo de Autoria e nos artefatos móveis.

### Adicionado

- shell responsivo com entrada explícita **Estudo/Autoria** na mesma aplicação
  web e APK, landing de Workspaces/Coleções e destinos registrados Mapa,
  Desenho, Conteúdo e Auditoria, preparado para Resultados contextual;
- projeção canônica revisionada de estado dos workspaces e microssequências,
  distinguindo planejamento, análise, materialização, finding e pronto sem usar
  contagem de cards como meta nem depender de cache visitado;
- editor progressivo de Resources com escolha explícita entre conjuntos,
  famílias/facetas, paginação e aplicação a curso, lição, microssequência ou
  grupo de microssequências, preservando membros fora da página;
- cliente de Autoria vinculado à réplica da conta para lista, Mapa, Desenho,
  findings paginados, conteúdo transitório e sincronização limitada das filas;
- ferramenta agrupada `gerirDesenhoInstrucional` no MCP e na Action para ler o
  slice JIT de uma microssequência, consultar um contrato promovido por vez e
  persistir análise, assignments, `ResourceSet`, snapshot, blueprint e
  manifesto pelas mesmas operações versionadas do backend;
- oito chunks recuperáveis de knowledge para análise instrucional,
  granularidade, elaboração, evidência e prática, tarefas profissionais,
  resolução, descoberta sob `ResourceSet` e conformidade, com seleção
  determinística por intenção e contexto;
- regressão de engenharia versionada para os cenários multidisciplinares A–H
  da #104, incluindo variação Auto local, preservação de override manual e
  bloqueio por `research_lock`, sem alegação de validação educacional;
- persistência relacional normalizada, imutável e versionada para análise
  instrucional, definições e atribuições de parâmetros, snapshots efetivos,
  `ResourceSet`, blueprints pedagógicos v2 e manifestos de materialização, com
  CAS, idempotência, proveniência e referências exatas entre os artefatos;
- resolvedor determinístico de parâmetros por
  `workspace → course → module → lesson → microsequence`, com prioridade
  `research_lock` → override manual → Auto → default, substituição integral pelo
  ancestral aplicável mais próximo dentro do modo, conflito explícito para
  duplicidade do mesmo modo no mesmo escopo e lock como barreira separada;
- binding versionado entre análise, snapshot efetivo e blueprint pedagógico v2,
  acompanhado de diff factual entre plano e materialização, sem transformar a
  comparação determinística em parecer pedagógico;
- réplica fracionada do estado de desenho em `syncState` e fila não canônica
  somente para override manual ou restauração de Auto, sempre sujeitas a nova
  validação remota de revisão, capacidade e locks;
- evidência pública reproduzível do orçamento serializado de análise, snapshot
  e manifesto em um cenário de 500 microssequências;
- capítulo de desenho instrucional parametrizado distingue construtos
  científicos, operacionalizações do AraLearn, propriedades técnicas e
  hipóteses empíricas, preservando conjuntos, vetores e relações quando um
  score apagaria informação;
- o diagnóstico pedagógico contextual passa a integrar a autoria estrutural:
  condições de aprendizagem, exigências do conteúdo,
  dificuldades previstas e respostas de desenho ficam vinculadas por
  microssequência e são apresentadas para decisão humana antes dos cards;
- o package `aralearn.resource.terminal_session` representa sessões textuais
  observáveis e ordenadas sem executar comandos, com streams separados,
  acessibilidade, rolagem local e prática determinística somente sobre entradas;
- um corpus versionado de cinco cenários contrasta lacuna material, contexto já
  suficiente, área não técnica, pedido completo e risco de densidade, sem alegar
  eficácia pedagógica.

### Alterado

- Coleções passa a integrar Autoria; Estudo permanece centrado em Trilhas e no
  leitor, sem chat ou controles administrativos instrucionais;
- parâmetros aplicáveis são apresentados por valor efetivo, origem, Auto,
  controle estruturado e lock não editável, sem formulário extenso, IDs ou JSON;
- o leitor corrente abre alvos de Mapa/Auditoria e restaura o contexto de
  Autoria ou a seleção anterior de Estudo, inclusive para workspace
  compartilhado que não foi adicionado a Trilhas;
- os system prompts distribuídos passam a conter somente protocolo e
  invariantes estáveis; teoria, exemplos e o catálogo de parâmetros ficam no
  knowledge JIT, enquanto o workspace persistido continua sendo a fonte
  canônica entre sessões;
- a materialização remota passa a seguir análise → bootstrap versionado de
  `ResourceSet` quando necessário → assignments → snapshot → descoberta
  restrita → blueprint → cards em memória → validação → persistência →
  releitura → manifesto, sempre uma microssequência por vez;
- `contracts` da biblioteca de resources entrega exatamente uma versão por
  chamada; política e `ResourceSet` podem bloquear aproximações, que nunca são
  tratadas como equivalência silenciosa;
- o planejamento separa fontes e objetivo, análise instrucional,
  parâmetros, disponibilidade e seleção de resources, blueprint contextual e
  materialização; cards, palavras, caracteres e quantidade de resources passam
  a ser descritos apenas como métricas derivadas;
- `ResourceSet` separa o conjunto exato de `package@version` disponível da
  seleção local e das instâncias realmente materializadas, sem tratar
  `canonical`, `versatile` e `substitute` como equivalência; cada seleção aponta
  para o mesmo conjunto versionado que autoriza package, ajuste e papel;
- workspaces anteriores à análise parametrizada permanecem explicitamente
  `unresolved`; conteúdo já materializado é projetado como
  `legacy_unrestricted`, sem inventar valores retroativos nem converter o
  catálogo histórico em um `ResourceSet` fictício;
- a autoria passa a consultar primeiro o contexto disponível, perguntar somente
  quando a informação ausente muda materialmente o desenho e persistir apenas
  contexto e decisões aprovadas, sem persistir conversa ou raciocínio privado;
- auditorias passam a confrontar diagnóstico, plano e cards, incluindo resposta
  prometida ausente, prática sem base, representação inadequada, perda de
  cobertura e dependência de meio externo indisponível;
- documentação pública reorganizada como material de aprendizagem, com
  apresentação do produto, percursos por finalidade, explicações progressivas
  dos conceitos técnicos e pedagógicos, justificativas das decisões e
  referências bibliográficas legíveis;
- guias de uso, autoria, administração, desenvolvimento e implantação passam a
  declarar pré-condições, procedimentos, resultados esperados, comportamento
  sem conexão e formas seguras de recuperação;
- materiais humanos e instruções executáveis de autoria passam a ter funções
  editoriais explícitas, evitando que a concisão necessária aos modelos de
  linguagem determine a profundidade da documentação destinada às pessoas;
- diagramas sistêmicos preservam a organização vertical e usam uma única
  superfície praticável, com zoom e pan no card, pinça no celular e exploração
  em tela cheia por controles compactos em ícones, sem sobrepor o desenho;
- os comandos de diminuir e aumentar ficam disponíveis no próprio quadro; a
  exploração conserva a largura móvel, deixa o retorno separado e recupera o
  enquadramento global ao atingir o menor zoom;
- os modos contextuais passam à barra superior, liberando altura para o card; no
  leitor, o nome do curso deixa de ocupar uma linha visual, o painel recebe um
  ícone de áreas e a geometria móvel fica simétrica mesmo quando há scrollbar;
- a prosa principal passa a 15,5 px, com entrelinha e espaçamentos proporcionais,
  sem reduzir alvos de toque nem controles e textos interativos;
- a ordenação passa a permutar pelo menos dois trechos nos próprios campos de
  `paragraph` e `table`, inclusive entre instâncias ou células diferentes, com
  setas por ícone para a esquerda e a direita;
- o dimensionamento da autoria estrutural volta a decorrer do escopo, das
  dependências, das dificuldades e da progressão, sem cotas pedagógicas de
  cards, microssequências, Partes ou alternativas.

### Corrigido

- caches de Autoria passam a avançar monotonicamente por revisão e a falhar de
  forma best-effort; fila de Desenho é encontrada na inicialização, reconexão e
  saída, sem exigir reabrir a microssequência;
- conflito de parâmetro prevalece visualmente sobre pendência, e escolher Auto
  coalesce override local ainda não enviado em vez de aplicá-lo depois;
- paginação, pesquisa e filtros de Resources conservam desmarcações e membros
  invisíveis; aplicação parcial mantém resultado por alvo e caminho explícito
  de recuperação;
- a extensão SQL da continuidade preserva as operações já vigentes e passa a
  validar `representationSelection` e `pedagogicalDiagnosis` sem substituir o
  validador anterior nem converter o novo desenho em `authoring_state`
  monolítico;
- lacunas em destinos distintos da tabela de transição mantêm valor e opções
  próprios, mesmo quando as respostas estruturais coincidem;
- diagramas complexos deixam de depender de barras aninhadas no Android; o
  quadro mantém sua geometria enquanto o próprio desenho recebe zoom e pan;
- a edição manual volta a atuar diretamente nos rótulos textuais visíveis, com
  caret e contorno no próprio resource, sem formulário auxiliar, texto técnico
  ou alteração da geometria do card;
- o embaralhamento de alternativas volta a admitir qualquer permutação,
  inclusive a ordem autoral original, sem viés de rotação.

### Removido

- a entrada visual de Chatbot/assistência autoral interna e a duplicação de
  Coleções em Estudo; linguagem natural de planejamento permanece no GPT
  externo conectado ao workspace;
- a calibração pedagógica global, seu perfil local, a terceira superfície do
  painel e as exportações de instruções calibradas deixam de integrar o produto;
  as decisões pedagógicas passam a ser locais e justificadas por
  microssequência;
- o encaixe de correspondências deixa de existir como resposta autônoma;
  correspondências simples passam a usar lacunas independentes nos campos
  textuais em que cada relação é lida.

## [0.0.19] - 2026-08-13

### Adicionado

- corpus documental técnico-científico reconciliado com a implementação,
  incluindo glossário técnico, matriz de conformidade entre documentação e
  código, percurso de leitura para pesquisa e bibliografia acadêmica ampliada;
- fundamentação explícita das decisões pedagógicas, arquiteturais e de
  avaliação do artefato, distinguindo evidência, hipótese de projeto, decisão
  vigente e limitação ainda aberta.

### Alterado

- documentação pública, material autoral e pacotes derivados passam a usar
  terminologia precisa de computação e educação, conforme a revisão
  técnico-documental do estado implementado;
- diagramas relacionais compatíveis com leitura vertical passam a priorizar o
  eixo superior-inferior em telas móveis, preservando as convenções cuja
  orientação horizontal é semanticamente relevante.

### Corrigido

- `chart` e `plane` voltam a materializar gráficos sob a política de segurança
  de conteúdo do app, por meio do interpretador de expressões do Vega
  distribuído para operação local e offline;
- lacunas repetidas em tabelas de transição e outros packages passam a manter
  estado e opções independentes, sem preencher controles distintos em bloco;
- enquadramento e orientação de diagramas densos reduzem rolagem lateral
  desnecessária no celular sem comprimir a representação acadêmica.

> As entradas de versões anteriores preservam os nomes e as interfaces usados
> em seu contexto histórico. A terminologia vigente está definida em
> `docs/glossario-tecnico.md`.

## [0.0.18] - 2026-08-13

### Adicionado

- biblioteca progressiva de `resources`, organizada por vocabulários e perfis
  acadêmicos, com descoberta, busca, inspeção, contratos seletivos, validação e
  auditoria por uma única ferramenta MCP;
- curso oficial `AraLearn: Catálogo de recursos`, com 32 microssequências e 64
  cards para exercitar os packages de conteúdo e resposta no fluxo real;
- conversa iterativa na assistência de cards, com recomposição estrutural,
  versões limitadas, ramificação, desfazer, refazer e restauração determinística.

### Alterado

- o kernel deixa de conhecer a lista concreta de packages; o índice é gerado a
  partir das pastas instaladas e compartilhado entre navegador e Edge Runtime;
- o GPT escolhe representações por intenção e facetas antes de receber somente
  os contratos necessários, podendo combinar múltiplos conteúdos compatíveis;
- módulos de uma única lição abrem diretamente no ponto de estudo pertinente,
  sem alterar a hierarquia ou a navegação de Autoria;
- decisões representacionais substitutivas preservam intenção, limitações e
  proveniência sem bloquear a produção do curso.

### Corrigido

- assistência por API distingue edição textual de troca de representação e
  conserva explicações sem alteração dentro da conversa;
- auditoria recusa cards estruturalmente inválidos e não classifica como
  canônica uma modalidade prática ausente;
- navegação do histórico reconhece pedidos naturais em português sem confundir
  menções explicativas, negações, títulos ou rótulos com operações estruturais.

### Removido

- rota produtiva `/teste-recursos`, substituída pelo curso oficial no catálogo;
- ferramenta intermediária de consulta de packages, endpoints REST paralelos e
  contrato conversacional anterior da assistência.

## [0.0.17] - 2026-08-12

### Alterado

- modo Estudo, edição, assistência, autoria MCP e Edge Runtime passam pelo
  mesmo kernel e pelo registro versionado de packages, sem projeção para um
  contrato anterior;
- `graph` apresenta relações fora do desenho e `relation_map` materializa
  correspondências em linhas DOM responsivas, inclusive no card completo;
- os contratos de `choice`, `gap`, `ordering`, `flow` e `table` são
  materializados exclusivamente por seus packages;
- o backend publica um manifesto corrente achatado, sem cadeia de wrappers,
  e reutiliza uma única raiz autoral oficial por curso do catálogo.

### Corrigido

- enunciados de `choice` deixam de ser duplicados em `paragraph`;
- rótulos de `graph` e `relation_map` deixam de se sobrepor a arestas,
  conectores e outros elementos em larguras móveis;
- a montagem de tabelas preserva multilinhas, contém a rolagem horizontal e
  ocupa a largura disponível quando o conteúdo é curto.

### Removido

- renderer e normalizador monolíticos, contratos globais de resource,
  projeções intermediárias e módulos auxiliares exclusivos do formato
  abolido;
- alvos antigos de observação e qualquer aceitação de cards fora do envelope
  fechado `aralearn.library.v1`;
- funções intermediárias do manifesto remoto e o recurso transitório de
  reatribuição de raiz do catálogo.

## [0.0.16] - 2026-08-12

### Adicionado

- kernel de cards independente dos packages de conteúdo, resposta e feedback,
  com catálogo compacto e contrato versionado consultado somente após a escolha
  pedagógica do resource;
- calibração autoral mínima em quatro blocos declarativos, com preset seguro,
  edição offline e precedência explícita sem tornar o núcleo do motor editável;
- avaliador de blueprint pedagógico para impedir teoria condensada, siglas sem
  referente, prática sem preparação e quantidade de cards definida por custo;
- galeria visual package-native e cobertura mobile dos 19 packages instalados.

### Alterado

- biblioteca, cursos oficiais, autoria incremental, Action e MCP passam a usar
  exclusivamente `aralearn.library.v1` e instâncias `id/package/version/data`;
- `graph` e `relation_map` foram reconstruídos com layout determinístico,
  alternativa textual integral e rótulos contidos em telas estreitas;
- assistência e edição manual de cards operam diretamente nas folhas textuais
  dos packages, preservando identidade, versão, estrutura e respostas formais;
- materiais do Chatbot orientam progressão do zero, explicação em camadas,
  escolha cognitiva de resources e prática abundante conforme a microssequência.

### Corrigido

- tema, retomada, feedback e avanço respondem localmente mesmo quando uma
  requisição remota fica pendurada;
- retomada deixa de exigir alternância de processo para reabilitar o card;
- expressões técnicas seguidas de sigla, como `Transmission Control Protocol
  (TCP)`, deixam de receber destaque parcial ambíguo;
- edição offline de feedback sobrevive à recarga e sincroniza sem converter o
  card para a representação anterior.

### Removido

- contrato monolítico v4, estados burocráticos de publicação na
  microssequência, rotas globais de resource e fallback de assistência para
  cards antigos;
- harness antigo de assistência e galeria visual dependente do documento v4.

## [0.0.14] - 2026-08-01

### Adicionado

- interface clara e minimalista com modos Sistema, Claro e Escuro, ícones SVG
  coerentes e os dezoito recursos didáticos adaptados aos dois temas;
- Central progressiva para localizar workspaces em construção, cursos em
  Trilhas, avaliações, Coleções, itens para rever, observações e pendências do
  dispositivo;
- workspaces educacionais administráveis pelo aplicativo, com convites, seis
  papéis locais, composição corrente dos cursos e capacidades compartilhadas
  com Chatbot e Plugin;
- observações pedagógicas situadas no card, com categorias, resposta do
  responsável, triagem qualitativa e funcionamento offline;
- estado de estudo não punitivo para continuar, concluir estruturalmente e
  marcar cards para rever, sem armazenar tempo, tentativas, acertos ou erros;
- autoria composta por curso, módulo, lição, tópico, microssequência e card,
  com uma única representação corrente de cada parte e materialização
  incremental por microssequência;
- fluxo editorial em que autores submetem a publicação privada escolhida,
  inclusive parcial, e contas editoriais podem inspecionar, corrigir, devolver,
  aprovar e publicar trabalhos de terceiros;
- administração conversacional de `Coleções`, incluindo criação, atualização,
  retirada, transferência e realocação de cursos;
- brief persistente e orientação RAG para registrar público, objetivo, fontes,
  recorte e decisões do curso sem copiar anexos para o banco;
- feed limitado das alterações recentes e recibos idempotentes temporários
  para continuidade segura da conversa sem snapshots do documento completo.

### Corrigido

- o modo Editar passa a sincronizar somente as microssequências confirmadas e
  publica uma prévia privada parcial; correções em cursos oficiais criam um
  curso privado em Trilhas sem alterar a publicação do catálogo;
- navegação, toque, retorno entre telas e controles de estudo permanecem
  imediatos em cursos extensos, no navegador e no Android;
- a Action do ChatGPT passa a aceitar estrutura planejada e cards completos
  pelos campos inequívocos `parts`, `cardsJson` e `cardJson`, eliminando a
  rejeição que deixava um workspace recém-criado vazio;
- Chatbot e Plugin usam o mesmo conjunto de operações e resolvem as
  capacidades pela conta OAuth conectada, sem separar artificialmente um GPT
  privado de outro administrativo;
- cursos oficiais só podem ser lidos como fonte de autoria quando pertencem às
  `Trilhas` da conta ou quando a conta possui capacidade editorial;
- a listagem dos próprios envios editoriais volta a funcionar para autores
  privados sem expor a fila de outras contas;
- a retirada conversacional de um curso de `Trilhas` preserva a publicação
  oficial ou arquiva somente a publicação privada própria, com idempotência,
  compare-and-swap e bloqueio de submissão ainda ativa;
- publicação editorial própria deixa de exigir uma submissão fictícia, ao
  passo que a publicação de trabalho alheio permanece vinculada exatamente à
  submissão analisada;
- lacunas autorais são compiladas de `{gap:id}` e `gaps` para a notação
  canônica antes da persistência, e notação interna ou misturada recebe erro
  preciso sem gravar o lote;
- tópicos de lições podem ser corrigidos depois da criação e cursos retirados
  podem ser consultados explicitamente pela administração do catálogo;
- leitores de `Trilhas` e `Coleções` passam a depender apenas da autoridade
  vigente do modelo composto, sem símbolo removido do corte anterior;
- o YAML da Action conserva todas as operações abaixo do orçamento de
  importação e mantém `components.schemas` em formato OpenAPI válido;
- artefatos de publicação são pré-registrados antes do upload, de modo que
  falhas de rede, timeout ou concorrência deixem uma reserva coletável em vez
  de um objeto invisível ao plano de controle;
- o feed pessoal e seu ledger idempotente passam a executar a política de
  retenção automaticamente, no máximo uma vez por dia, sem depender de uma
  chamada administrativa manual.

### Alterado

- o leitor mantém o card como superfície principal: Ler oculta controles de
  autoria e Editar oferece seleção de recursos, edição textual, pedido à IA,
  prévia, aplicação, descarte e uma reversão compacta no próprio contexto;
- a documentação pública passa a ser organizada por público, auditada quanto a
  links, linguagem, neutralidade de domínio e coerência com o produto corrente;
- a publicação de cada curso do workspace agora mantém um vínculo compacto por
  destino: a primeira chamada cria e as seguintes atualizam automaticamente a
  mesma identidade, sem modo manual nem dependência da conversa anterior;
- workspaces deixam de armazenar revisões integrais: cada alteração grava
  somente as partes afetadas, e `revision` atua apenas como controle de
  concorrência;
- cada curso publicado conserva somente a revisão compacta corrente; o
  artefato substituído e os artefatos de submissões encerradas ficam elegíveis
  à coleta de órfãos;
- o feed de revisões conserva somente o sinal mais recente por curso e
  audiência, inclusive um tombstone por curso retirado, sem acumular sinais de
  republicações nem perder a semântica de cursor;
- publicação privada parcial continua permitida para estudo durante a
  construção, enquanto o catálogo aceita somente cursos completos;
- instruções e conhecimento do Chatbot orientam criação em lotes pequenos,
  revisão conceitual pelas microteorias e uso rastreável de fontes atuais,
  oficiais e primárias.

### Removido

- histórico restaurável de workspaces, snapshots integrais, cadeias de
  revisões publicadas e operações externas genéricas de inserir ou substituir
  entidades completas;
- fluxos administrativos duplicados e resíduos dos contratos de autoria
  substituídos.

## [0.0.13] - 2026-07-29

### Adicionado

- seleção explícita do card inteiro ou de recursos identificados, prévia
  renderizada e criação de um card antes, depois, no fim ou em uma nova
  microssequência;
- recursos `system_map` e `reaction`, integrados ao contrato, à autoria, à
  validação, à persistência, ao runtime de estudo e à galeria responsiva;
- workspaces MCP versionados com mutações atômicas, leitura de cursos
  existentes, publicação privada parcial e revisão de microteorias no chat.

### Corrigido

- o painel superior de autoria e seus comandos de criação, organização e
  assistência por linguagem voltam a ficar disponíveis nos cursos selecionados;
- a mensagem de conta limitada a estudo foi removida sem introduzir alça de
  movimentação dentro dos cards de estudo;
- reparos e criações de card passam a ocupar uma área de autoria local
  protegida contra substituição silenciosa por uma nova revisão do catálogo;
- a aba `Trilhas` identifica alterações locais em cursos do catálogo e privados,
  diferencia a existência de revisão oficial nova e oferece descarte explícito
  com confirmação, compare-and-swap e recarga da projeção; cancelamento,
  indisponibilidade, fila pendente ou corrida preservam o trabalho;
- a validação semântica de reparos localizados tolera achados antigos
  inalterados, mas recusa ocorrências novas ou agravadas, inclusive nos campos
  visíveis de `reaction`;
- guides preservam integralmente `exclude` e `avoid`; barreiras que não cabem
  no contexto seguro interrompem o pedido antes da chamada externa;
- ingestão de PDF, DOCX e texto passa a limitar bytes, páginas, entradas,
  expansão, tempo e conteúdo extraído antes de entregar contexto ao provider;
- o bridge local exige token forte e origem exata, limita entrada e saída,
  valida a projeção estrita no processo e o schema canônico no cliente, oculta
  todo diagnóstico que possa repetir o conteúdo do card e remove os temporários
  em todas as terminações;
- os schemas enviados aos providers deixam de conter ramos vazios em recursos
  complexos e toda resposta estruturada volta a ser validada pelo contrato
  canônico antes da prévia;
- `afterBlocks` passa a aceitar de um a cinco blocos com IDs únicos, preservando
  alvos de reparo inequívocos e o orçamento móvel do schema;
- pedidos de prática com lacuna informam ao provider os campos interativos
  autorizados e proíbem repetir a resposta em texto ou geometria já visível;
- a dependência transitiva `brace-expansion` avança para `5.0.8`, eliminando a
  vulnerabilidade de esgotamento de memória apontada pela auditoria npm.

### Alterado

- a assistência por API repara o card ou os recursos selecionados e cria um
  card por pedido, com contexto limitado, schema exato, prévia mínima e
  fingerprint do escopo;
- o smoke real e o harness determinístico passam a exercitar as três fases de
  assistência atômica de revisão;
- a consulta unitária do registro de resources deixa de clonar as dezoito
  definições a cada card, reduzindo o custo de validação e projeção de cursos
  extensos sem alterar o contrato público;
- o GPT de autoria apresenta por padrão somente as microteorias e a quantidade
  de práticas, mantendo o documento integral disponível sob consulta;
- a autoria estrutural externa usa exclusivamente OAuth 2.1 e MCP, com
  permissões efetivas resolvidas no banco.

### Removido

- geração e reparo integral de microssequência, sessões de intervenção,
  seletor de representação preferida, feedback iterativo e fluxo granular
  anterior;
- contratos, prompts, runtimes, benchmarks e testes exclusivos desse motor;
- Edge REST de autoria, chaves pessoais `arl_...`, emissão e rotação de
  credenciais, painel de chaves e caminhos de implantação correspondentes.

## [0.0.12] - 2026-07-28

### Corrigido

- a origem de cada curso na biblioteca passou a ser obrigatória e sincronizada
  para a réplica local; a interface não classifica mais cursos pela ausência de
  `owner_id`;
- o curso de teste Laboratório AraLearn foi retirado das coleções, seleções e
  da biblioteca.

### Removido

- fallback de interface que tratava qualquer curso sem proprietário recebido
  como publicação de catálogo.

## [0.0.11] - 2026-07-28

### Adicionado

- plano de controle de autoria com artefatos JSON imutáveis no Supabase Storage,
  hashing canônico, referências pequenas, leases e feed de revisões;
- upload retomável TUS para artefatos maiores e verificação de hash, tamanho e
  UTF-8 em toda releitura;
- testes de concorrência que comprovam uma única gravação para três pedidos
  simultâneos com o mesmo `requestId`.

### Corrigido

- materiais de Instruções e Conhecimento do Chatbot passam a abrir o seletor nativo de arquivo no APK Android;
- a API e o MCP de autoria aceitam a origem segura do WebView Android, permitindo listar e criar chaves pessoais no aplicativo.
- a Action de autoria repete gravações transitórias de forma idempotente, informa quando tentar novamente e preserva a retomada do registro de fontes;

### Alterado

- planos, ledgers, especificações, submissões, auditorias e revisões completas
  deixam de ocupar JSONB no PostgreSQL;
- publicação privada e oficial passa a trocar um ponteiro de revisão imutável,
  sem reconstruir ou materializar cards no banco;
- o MCP aceita mensagens maiores sem herdar o orçamento reduzido das Actions;
- o limite artificial de 30 mil linhas relacionais é retirado da validação de
  cursos, pois o novo fluxo não converte revisões para linhas remotas;
- o planejamento de cursos passa a revisar automaticamente a cobertura da ementa, os pré-requisitos e a diversidade de prática antes de gravar o plano;
- os materiais de autoria incluem a revisão de cobertura e a retomada automática do registro de fontes para ChatGPT e demais assistentes compatíveis.

### Removido

- árvore pedagógica remota, staging relacional, cópias pessoais e correções
  pontuais por linha;
- rotas, ferramentas MCP, OpenAPI, testes e documentação do fluxo relacional
  anterior;
- limites locais de tamanho do ArtifactStore, das mensagens MCP e dos corpos
  REST fora do orçamento inevitável das Actions e da plataforma hospedada.

## [0.0.10] - 2026-07-24

### Adicionado

- API de autoria do catálogo com planejamento, produção, auditoria, reparo, bloqueio por dúvida, validação e publicação retomável em partes;
- papéis editoriais por UUID, clientes com chave restrita, rotação, limite de requisições, auditoria e retenção do material transitório;
- importação iconográfica de curso privado na aba Trilhas e de curso público autorizado na aba Coleções;
- pacotes públicos de autoria para ChatGPT, Gemini, Microsoft 365, Claude e integrações genéricas, com esquemas, exemplos e OpenAPI;
- gateway MCP remoto de autoria, com transporte Streamable HTTP, ferramentas isoladas por escopo e o mesmo núcleo idempotente da API REST;
- comprovante assinado da releitura de cada entrega antes da auditoria, vinculado ao autor, ao cliente e ao hash persistido;
- autoria privada por integrações pessoais, com emissão, renovação e revogação de chaves restritas pela própria conta;
- oferta autorizada de um curso pessoal ao catálogo, sem permitir que a conta autora publique diretamente;
- intervenção assistida com seleção granular de cards e blocos, proteção do escopo escolhido e cópia pessoal antes da primeira alteração de um curso oficial;
- recurso declarativo para fórmulas matemáticas e químicas, prática digitada em lacunas, fluxogramas ramificados e acessibilidade dos recursos estruturados;
- conteúdo multilíngue com idioma BCP 47, direção de escrita e preservação relacional dos metadados;
- diagnóstico automatizado da implantação, verificação do site publicado e ensaios reais de confirmação e recuperação de conta no Supabase local.
- linguagem formal de autoria para lacunas, com marcadores `{gap:id}`, respostas por escolha ou digitação e compilação determinística para o contrato público;
- lacunas interativas em parágrafo, código, tabela, fluxograma, árvore, grafo, mapa de relações, matriz, plano, fórmula e composição de blocos;
- contrato consultável de recursos, com forma dos dados, usos pedagógicos, limitações, exemplos válidos e campos interativos de cada representação;
- mapa pedagógico de conceitos, operações e equívocos previsíveis, usado para continuidade entre partes e retomada do conhecimento anterior;
- ferramentas editoriais para consultar e organizar o catálogo, suas coleções e a árvore de cada curso sem acesso direto às tabelas;
- ferramentas pessoais para consultar cursos selecionados e organizar trilhas privadas com o mesmo isolamento aplicado no aplicativo;
- correção de conteúdo restrita a uma microssequência, com validação do curso remontado, gravação somente do recorte e cópia pessoal automática quando a edição parte de uma publicação oficial;
- coleção reservada `Outros`, que mantém todos os cursos oficiais classificados enquanto permite reorganizar e aposentar as demais coleções.

### Alterado

- a biblioteca passa a reunir a configuração do chatbot do ChatGPT em um percurso curto de materiais, configuração e chave pessoal;
- Trilhas adota o mesmo padrão visual de Coleções e identifica a origem pelos cartões verdes de cursos oficiais e vermelhos de cursos pessoais, sem chips;
- cursos oferecidos e aceitos deixam a área privada e passam a ocupar a própria árvore oficial do catálogo, sem duplicação;
- a aba Trilhas identifica visualmente cursos do Catálogo e cursos Privados, inclusive cópias pessoais alteradas;
- o gateway MCP permite oferecer cursos próprios, acompanhar ofertas e executar a revisão editorial com permissões separadas;
- a publicação assistida usa as mesmas regras do contrato v3, da normalização relacional e do importador idempotente do catálogo;
- o papel de publicador permanece separado da administração de dados pessoais;
- quotas conservadoras e manutenção incremental limitam o espaço ocupado pelos rascunhos sem apagar publicações ou perder idempotência;
- o planejamento autoral passa a declarar pré-requisitos, idioma, escopo, resultados observáveis, operações e âncoras de contexto, com exemplo resolvido e prática suficiente antes da publicação;
- a implantação passa a distinguir os ambientes comprovados dos caminhos que ainda exigem adaptação, sem apresentar SharePoint, outro serviço de dados ou Supabase auto-hospedado como compatibilidade pronta;
- processos hospedados usam as chaves `sb_publishable_` e `sb_secret_` atuais do Supabase, enquanto as JWTs legadas ficam restritas ao stack local descartável;
- a primeira implantação da autoria gera dois segredos próprios e independentes para integrações pessoais e comprovantes de auditoria, sem gravá-los no computador.
- o agente de autoria passa a enviar somente campos formais; frases em linguagem natural orientam o conteúdo, mas não são convertidas em estrutura visual ou HTML;
- a seleção de recursos passa a considerar a operação de aprendizagem e a representação necessária, evitando usar parágrafo ou escolha quando tabela, código, hierarquia, fluxo, relação, espaço ou notação fazem parte do raciocínio;
- respostas digitadas admitem somente variantes literais declaradas e normalização objetiva, sem expressões regulares ou equivalência semântica inferida;
- a especificação de uma parte recebe o contorno imutável do plano já persistido e envia somente decisões autorais, reduzindo repetições e rejeições evitáveis;
- operações de consulta pelo MCP deixam de exigir identificadores de idempotência, mantidos apenas nas mutações;
- relações de pré-requisito passam a ser avaliadas de forma transitiva, com rejeição de ciclos e transporte apenas do recorte causal necessário à parte seguinte;
- cards retirados por uma correção conservam somente a identidade necessária para progresso e comentários; blocos e demais filhos continuam sendo removidos fisicamente.

### Corrigido

- a exclusão de curso privado não deixa execuções publicadas em uma forma inválida;
- a retirada de cursos de Trilhas não falha ao atualizar o histórico de autoria;
- a especificação distribuída para Actions expõe todos os campos exigidos pela API e elimina parâmetros duplicados;
- falhas de implantação interrompem o processo na primeira etapa inválida e o site não é publicado contra uma revisão incompatível do banco;
- validações de continuidade preservam afirmações compartilhadas entre cards e rejeitam referências históricas divergentes;
- o smoke hospedado aceita a secret key moderna sem enviá-la como token Bearer.
- a validação editorial do catálogo passa a respeitar o modelo enxuto, sem consultar tombstones removidos das tabelas de conteúdo, e a contagem da árvore deixa de depender de SQL dinâmico ambíguo.
- a validação editorial passa a usar o hash canônico já persistido no curso, em vez de chamar o cálculo removido pelo corte enxuto.
- o roteiro de implantação aceita de forma segura as listas de origens copiadas do PowerShell, sem transformar a lista inteira em uma URL inválida.
- a fronteira MCP valida recursivamente os dados recebidos e informa o caminho e a causa de cada rejeição;
- a intenção de publicação, o registro de fontes e a auditoria das dez dimensões passam a ter formas completas e inequívocas no contrato exposto ao agente;
- respostas de autoria informam a próxima ação útil e conservam as etapas obrigatórias de releitura, auditoria, validação e confirmação de publicação;
- variantes de resposta em fluxogramas passam a aceitar apenas valores literais, sem o antigo campo de expressão regular no contrato, no runtime ou nas linhas relacionais.

## [0.0.9] - 2026-07-20

### Adicionado

- schema relacional PostgreSQL/Supabase para a árvore didática, progresso, comentários, dispositivos, mutações idempotentes e feed incremental de alterações;
- autenticação por e-mail e senha com cadastro, confirmação, recuperação, sessão persistida, renovação e saída no runtime JavaScript compartilhado pela web e pelo APK;
- porta de autenticação compacta e iconográfica, saída sem tela transitória e exclusão autenticada da própria conta com limpeza dos dados pessoais remotos e da réplica local;
- réplica relacional `aralearn-relational-v2` no IndexedDB, com outbox, cursor de sincronização e tombstones;
- conversores completos entre o contrato público v3 e linhas relacionais, com round-trip sem perda, validação e hash canônico;
- RPCs transacionais e autorizadas para catálogo compartilhado, seleção, cópia sob demanda, sincronização e substituição de cards de uma microssequência;
- documentação de desenvolvimento local, implantação Supabase, segurança, sincronização e corte de legado;
- coleções oficiais pesquisáveis e trilhas pessoais muitos-para-muitos, com ordenação offline, RLS e sincronização incremental.

### Alterado

- PostgreSQL/Supabase passa a ser a fonte canônica compartilhada; o IndexedDB funciona como réplica offline e nunca como documento único do projeto;
- o catálogo passa a ser exclusivamente remoto e lista somente metadados de cursos oficiais publicados;
- cada publicação oficial mantém uma única árvore compartilhada; adicionar um curso grava somente `user_course_selections` e baixa a réplica offline para o dispositivo;
- a primeira alteração autoral executa cópia sob demanda, com UUIDs novos, sem montar a árvore pessoal por requisições independentes do cliente;
- mudanças então denominadas `bottom-up` naquele fluxo histórico, progresso e
  comentários passam a atualizar somente as linhas afetadas;
- a sincronização passa a separar falhas retentáveis, autenticação necessária e rejeições definitivas, com bootstrap atômico por high-water, pull progressivo e proteção do trabalho local durante rebootstrap ou revogação;
- a réplica IndexedDB passa a ser isolada fisicamente por UUID de usuário, e toda gravação local expõe estado de durabilidade e pode ser aguardada por `flush()` no navegador e no Android;
- privilégios diretos das tabelas técnicas foram removidos, a retenção usa watermark de dispositivos ativos e a CSP limita conexões à origem Supabase configurada;
- o contrato JSON `aralearn.contract` versão 3 permanece como formato público de importação e exportação, contexto de geração, validação e visão de domínio em memória.
- UUIDs de entidades oficiais passam a ser derivados de `identityKey`, preservando progresso e comentários em republicações editoriais;
- árvores baixadas passam por validação relacional e contratual antes da troca atômica do cache;
- arquivar uma publicação retira seleções e estado pessoal de modo transacional, emite tombstones e impede exclusão física acidental do catálogo canônico;
- a interface da biblioteca passa a organizar o catálogo por coleções e os cursos selecionados por trilhas pessoais, preservando o runtime de estudo, edição e assistência completo na web e no Android.

### Corrigido

- erros transitórios de infraestrutura PostgreSQL durante o push agora revertem integralmente a operação e preservam a outbox para retry, em vez de registrar uma rejeição definitiva;
- fixtures SQL de cópia sob demanda passaram a verificar a árvore pessoal pelo escopo correto, sem ambiguidade com a publicação canônica.

### Removido

- catálogo operacional embarcado nos artefatos web e Android;
- persistência documental de projeto, progresso e comentários;
- leitura automática e migração do banco IndexedDB legado;
- funcionamento anônimo e caminhos de compatibilidade com o catálogo local anterior;
- compilador e loaders do catálogo embarcado, incluindo `scripts/compileEmbeddedCourseFromParts.mjs`.
- clonagem automática durante a seleção, refresh de cópia pessoal, `source_entity_id` por linha e caminhos de reconciliação da arquitetura anterior.

## [0.0.8] - 2026-07-18

### Alterado

- persistência local consolidada no IndexedDB para cursos do usuário, progresso e comentários;
- catálogo oficial carregado de forma assíncrona a partir de um manifesto único, com três cursos embarcados;
- contrato JSON validado estritamente na importação, na persistência e no empacotamento;
- geração `top-down` e `bottom-up`, nomes históricos daquela versão, unificada
  em uma configuração explícita de provider e perfil didático;
- runtime web e Android empacotado somente com módulos alcançáveis e cursos inscritos no manifesto;
- suíte ampliada com testes de progressão por toque, persistência real e artefatos publicados.

## [0.0.7] - 2026-07-10

### Adicionado

- curso embarcado `Dataprev: Analista de Processamento`, com os módulos `Segurança da Informação`, `Gestão de Servidores` e `Redes de Computadores`;
- trilha Dataprev composta por `24` lições, `175` microssequências e `1.052` cards validados;
- cursos `Microsoft Azure AI Fundamentals (AI-900)` e `Fundamentos de IA e Análise de Dados` no mesmo catálogo oficial.

### Alterado

- o curso embarcado passa a se chamar `Dataprev: Analista de Processamento` e tem objetivo alinhado à preparação completa para o cargo;
- o módulo inicial `Segurança da Informação` permanece estruturado nos dez tópicos do edital: políticas, procedimentos e gerenciamento, redes, vulnerabilidades e ataques, criptografia, softwares maliciosos, certificação digital, LGPD, IDS/IPS/SIEM e NIST Cybersecurity Framework 1.1;
- APK pública da versão `0.0.7` contém o catálogo oficial completo.

## [0.0.6] - 2026-07-08

### Alterado

- expansão do curso embarcado `Microsoft Azure AI Fundamentals (AI-900)` das Partes 01 a 04 para as Partes 01 a 12, agora com `9` módulos, `12` lições, `72` microssequências e `858` cards ativos;
- integração das Partes 05 a 12 feita sobre o seed já validado das Partes 01 a 04, sem reintroduzir tabelas vazias e outros defeitos estruturais dos arquivos de origem;
- correção estrutural do runtime e do contrato para não aceitar mais `table` com linhas vazias ou desalinhadas e para renderizar `tree` como hierarquia real em vez de lista plana;
- suíte pública atualizada com regressões específicas para o AI-900 expandido e para os cenários de tabela inválida e árvore hierárquica;
- APK pública de release atualizada com a versão completa do curso AI-900 até a Parte 12.

## [0.0.5] - 2026-07-03

### Alterado

- inclusão do curso embarcado `Microsoft Azure AI Fundamentals (AI-900)`, já compilado a partir das Partes 01 a 04, com `2` módulos, `4` lições, `24` microssequências e `269` cards ativos;
- revisão e normalização dos arquivos do curso AI-900 antes da incorporação ao seed oficial, com ajuste de `role`, `tree`, `relation_map` e `plane` ao contrato vigente e revisão editorial de textos e metadados;
- adição do compilador reutilizável `scripts/compileEmbeddedCourseFromParts.mjs` para recompilar cursos embarcados a partir de partes em `json` ou `zip` nas próximas rodadas;
- manifesto oficial dos cursos embarcados atualizado para carregar o novo curso AI-900 diretamente no app;
- correção do título visível do curso `Lógica de Programação 1` no seed oficial embarcado;
- APK pública de release atualizada com o curso AI-900 já embarcado, o catálogo reorganizado e o título corrigido de `Lógica de Programação 1`.

## [0.0.4] - 2026-07-02

### Alterado

- migração coerente dos cursos embarcados oficiais para `JSON` em `src/data/embedded-courses`, sem wrappers `*SeedCourse.js`, sem lista hardcoded de factories em `src/ui` e com manifesto único em `embedded-seed-manifest.json`;
- atualização do curso embarcado `Fundamentos de IA e Análise de Dados`, agora com `8` módulos, `8` lições, `96` microssequências e `582` cards ativos, com as Aulas 5, 6, 7 e 8 integradas ao app;
- revisão e normalização dos arquivos das Aulas 7 e 8 antes da incorporação ao seed oficial: remoção de campos extras de raiz, revisão editorial e ajuste de `composite` de exercício ao formato do contrato vigente;
- saneamento final da trilha de seed e adoção do manifesto como fonte única do catálogo oficial;
- carregamento Android alinhado ao mesmo manifesto usado na web;
- contrato ajustado para impedir `after` e `afterBlocks` com sintaxe de lacuna interativa;
- APK pública de release atualizada com o catálogo embarcado declarativo e a expansão de `Fundamentos` até a Aula 8.

## [0.0.3] - 2026-06-23

### Alterado

- atualização do curso embarcado `Fundamentos de IA e Análise de Dados`, agora com `4` módulos, `4` lições, `43` microssequências e a nova Aula 4 sobre dados em planilhas Excel com Pandas;
- Aula 4 cobrindo estrutura tabular, leitura de Excel, inspeção de `shape`, `columns` e `dtypes`, conversão de datas, filtros, estatísticas, agrupamentos e checagens simples de qualidade;
- revisão editorial do seed de `Fundamentos` para manter o texto natural e preciso também na nova aula, além de corrigir a passagem entre leitura de CSV e leitura de Excel;
- APK pública de release atualizada com a quarta aula integrada ao curso.

## [0.0.2] - 2026-06-18

### Alterado

- atualização do curso embarcado `Fundamentos de IA e Análise de Dados`, agora com `3` módulos, `3` lições, `32` microssequências e a nova Aula 3 sobre NumPy e Pandas;
- Aula 3 cobrindo leitura de CSV, métricas em colunas, filtros, classificação com `np.where()` e agrupamento por setor;
- revisão dos enunciados para manter a trilha focada no conteúdo e com linguagem natural;
- cards da Aula 3 agora repetem no próprio card os quadros e resumos necessários aos exercícios;
- APK pública de release atualizada com a versão corrigida do curso.

## [0.0.1] - 2026-06-17

### Adicionado

- aplicação web servida localmente, com projeto persistido no navegador;
- empacotamento Android por WebView, com build pública de depuração e release;
- contrato público `aralearn.contract`, versão `3`, para projeto, curso, módulo, lição, microssequência e card;
- edição de cursos, módulos, lições, microssequências e cards no app;
- importação e exportação em JSON;
- assistência top-down por API para transformar escopo em trilha;
- assistência então denominada `bottom-up` naquele fluxo histórico por API
  para gerar, corrigir, reforçar e continuar etapas locais;
- validações estruturais e didáticas antes de aceitar material gerado;
- renderização de cards como `paragraph`, `choice`, `composite`, `code`, `table`, `flow`, `tree`, `graph`, `relation_map`, `matrix` e `plane`;
- cursos embarcados editáveis para estudo e revisão no próprio app;
- suíte automatizada com testes, validação de exemplo público, smoke tests, harnesses e benchmarks.
