# Fluxos, instruções e contratos

Uma pessoa pode pedir ao assistente que examine uma explicação, proponha uma
mudança ou salve uma correção. Para transformar esse pedido em uma operação,
o assistente precisa reconhecer tanto o conteúdo envolvido quanto a decisão
autorizada. O servidor confere o alvo, o acesso e os dados enviados; a pessoa
confere se o resultado atende ao que pretendia.

Uma instrução em linguagem natural é também chamada de *prompt*. Ela expressa
uma intenção; o **contrato** define os campos aceitos e os efeitos de uma
operação, conforme a [referência dos contratos](aralearn-contract.md). Essa
passagem permite que uma conversa altere um curso de modo verificável.

## Fala humana e estado técnico

Considere o pedido “Este exemplo parece confuso; podemos usar outro?”. Ele abre
uma discussão. Depois de examinar o conteúdo salvo, o assistente pode apresentar
uma alternativa. Já “Substitua o exemplo por este caso e preserve a atividade”
autoriza uma alteração delimitada. A distinção entre discutir e aplicar depende
do pedido e das decisões anteriores da pessoa.

O assistente associa a intenção aos objetos do [modelo didático](modelo-didatico.md):
mapa curricular, explicação ou unidades de estudo. A explicação desenvolve a
base da microssequência, com suas fontes; as unidades organizam a apresentação e a
prática. Corrigir a explicação pode exigir examinar também unidades que dependem
dela, mas essa análise não autoriza alterações fora do trabalho acordado.

A orientação de funcionamento fornecida ao cliente fica em
[courseKnowledge.js](../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js).
Ela ajuda o assistente a selecionar tarefas e contexto. O servidor aplica as
regras verificáveis de acesso, formato e gravação; avaliar a clareza, a
progressão e a sustentação pelas fontes continua exigindo julgamento pedagógico
e inspeção humana.

## Uma autoridade, três entradas

O curso salvo no servidor é compartilhado pelas três formas de acesso. A
interface oferece campos e controles. O [Model Context Protocol (MCP)](autoria-mcp.md)
permite a clientes de IA descobrir e chamar ferramentas. [Actions](autoria-actions.md)
é a forma de acesso do cliente externo atualmente usado para esses testes;
suas operações são descritas em OpenAPI, um formato de especificação de APIs.
Uma API é uma interface pela qual programas enviam pedidos a outros programas.

Cada entrada chega às mesmas regras de autoria. O canal muda a forma de enviar
o pedido, mas o curso, os direitos de acesso e o significado da alteração
permanecem. A configuração específica de cada cliente está nos respectivos
guias de canal.

## Tarefas conversacionais

Uma **tarefa** corresponde a um trabalho delimitado, como consultar fontes ou
salvar uma explicação. O [catálogo compartilhado](../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js)
relaciona essas tarefas aos argumentos e resultados aceitos. Uma consulta reúne
informações; uma operação de escrita pode modificar o estado salvo.

| Trabalho | Leituras principais | Operações que alteram o curso |
| --- | --- | --- |
| planejar | `consultar_planejamento` | `salvar_mapa_curricular`, `salvar_ramo_curricular`, `aprovar_mapa_curricular` |
| desenvolver a explicação | `consultar_planejamento`, `preparar_revisao` | `salvar_explicacoes` |
| produzir unidades | `preparar_materializacao` (projeção opcional) | `salvar_parte`, `materializar_parte` |
| ajustar escolhas | `consultar_configuracao` | `ajustar_configuracao` |
| corrigir material | `consultar_observacoes`, `preparar_revisao` | `aplicar_correcoes`, `retomar_correcao` |
| conferir fontes | `consultar_fontes` | `manter_fonte`, `incorporar_pdf_como_fonte` |
| declarar revisão humana | `preparar_revisao` | `declarar_revisao` |

A [referência completa](autoria-mcp.md#tarefas-disponíveis) abrange as demais
etapas do ciclo autoral, dos perfis ao controle de acesso. Perfil público,
avatar e exclusão da conta permanecem na interface autenticada.

## Seleção progressiva de contexto

Para corrigir um exemplo, o assistente precisa ler seu texto, suas fontes e as
atividades que podem depender dele. Para aprovar um mapa, precisa recuperar o
mapa completo. O contexto é escolhido conforme a decisão: a quantidade de
conteúdo necessária varia com o trabalho.

| Leitura | Conteúdo necessário à decisão |
| --- | --- |
| planejamento | mapa completo por continuação; com parte ou microssequência indicada, somente o ramo e as dependências pertinentes |
| preparação de materialização | lote, explicações salvas, repertório, configuração e fontes pertinentes |
| configuração | escolhas aplicáveis, sua origem e registros da produção anterior |
| observações | entradas pendentes da explicação ou das unidades selecionadas |
| preparação de revisão | conteúdo e percurso que a correção pode afetar |
| fontes | página do catálogo, fonte selecionada ou vínculos de um conteúdo |
| componentes | candidatos adequados à função e contrato do componente escolhido |

`retomar_curso` também conserva o recorte de `parte` ou `microssequencia`, sem acrescentar o mapa inteiro à retomada focal. Para apenas conferir a situação do planejamento e recuperar sua referência vigente, `consultar_planejamento` aceita `resumo: true`. Essa leitura pequena não contém o mapa e não comprova sua inspeção.

Uma resposta pode conter apenas parte desses dados. A **continuação** é uma
referência devolvida pelo serviço para obter a parte seguinte do mesmo recorte.
O cliente a reutiliza sem interpretar nem editar seu valor. A leitura só está
completa quando todas as partes necessárias foram recuperadas. Se o curso mudar
entre páginas, o serviço exige reiniciar a leitura para preservar uma versão
coerente. A [reconstrução dos fragmentos](aralearn-contract.md#continuação-e-reconstrução-do-conteúdo)
explica os formatos e as posições usados nessa transferência.

Os dados podem permanecer estruturados para o assistente, enquanto a resposta
à pessoa apresenta o resultado e um link de inspeção. Quando a pessoa pede o
texto literal ou a configuração completa, o recorte precisa ser devolvido
fielmente; qualquer trecho indisponível permanece identificado. O tamanho da
resposta na conversa e a profundidade do material didático são escolhas distintas.

## Mapa curricular e bases explicativas

O mapa relaciona a finalidade e o público do curso ao que precisa ser ensinado,
aos conhecimentos de entrada e à ordem do percurso. Pode ser desenvolvido por
ramos e salvo como rascunho. A pessoa inspeciona a hierarquia completa, com suas
dependências e a cobertura dos conteúdos obrigatórios, e declara a aprovação da
versão que examinou.

Para construir um mapa extenso nos canais, `salvar_mapa_curricular` recebe primeiro público, pré-requisitos e todos os itens de escopo, com `modulos: []`. Esse início só é aceito enquanto o mapa não contém módulos. Em seguida, `salvar_ramo_curricular` acrescenta cada módulo, suas lições e suas microssequências, em ordem de dependência. Em Actions, essa tarefa está no grupo `estrutura_curricular`. Dependências, cobertura e fontes previstas usam as referências humanas do planejamento salvo.

Ao concluir `materializar_parte`, o link de resultado abre Conteúdo com o recorte
da parte produzida. A expressão “revisar a parte” na conversa conserva esse
destino. A seção de observações é usada para inspecionar apontamentos, enquanto
a declaração de revisão se refere a cada objeto salvo e à sua base pertinente.

Cada chamada conserva o conteúdo integral do objeto. Campos independentes podem ser acrescentados em chamadas posteriores, pois a edição de ramo preserva os campos omitidos. Dividir o trabalho dessa forma evita exigir a árvore inteira numa única chamada; não autoriza resumir objetivos, explicações ou relações para satisfazer o transporte. `salvar_mapa_curricular` com módulos preenchidos continua sendo uma substituição completa, não uma forma de acrescentar somente o próximo ramo. Ao terminar, o assistente consulta todas as páginas do planejamento completo e apresenta a versão salva para inspeção. Um rascunho ainda sem ramos ou com cobertura pendente não está pronto para aprovação.

A resposta de `salvar_mapa_curricular` confirma a persistência com
`revisaoDoCurso`, `situacao` e `referenciaParaAprovar`. Se ela se perder, o
assistente usa `consultar_planejamento` com `curso` e `resumo: true` para
recuperar a situação e a referência vigentes antes de decidir se falta alguma
escrita. A aprovação ocorre depois da inspeção do mapa, mediante decisão
explícita da pessoa sobre aquela versão. MCP e Actions usam o mesmo comportamento.

A explicação pode ser desenvolvida numa microssequência existente enquanto o
mapa ainda está em rascunho e antes de haver unidades. No foco **Conteúdo**, a
explicação e suas fontes podem constituir o resultado completo do trabalho. No
**Ciclo completo**, essa base sustenta também o desenho e a produção das
unidades. O [guia de autoria por conversa](criar-cursos-pelo-chat.md) apresenta
as decisões que a pessoa toma nesse percurso.

Depois de salvar explicações, o retorno identifica cada base em
`context.explicacoes`, com título e link de inspeção. O `deepLink` principal
abre a primeira microssequência afetada na seção Conteúdo, onde a explicação
pode ser lida mesmo antes das unidades. Use esses endereços para examinar as
bases; a seção `review` reúne os apontamentos sobre elas.

A aprovação do mapa, a autorização para produzir e a revisão do conteúdo têm
objetos diferentes. A primeira confirma a organização examinada; a segunda
delimita o trabalho a executar; a terceira registra a inspeção humana de uma
explicação ou unidade já salva. Aprovação e pedido de produção podem vir na
mesma mensagem. Quando o pedido já autoriza produzir sem a revisão curricular,
as operações de produção recebem `autonomo: true` por pedido humano expresso e
seguem com o mapa em rascunho, sem registrar aprovação humana. A revisão de
conteúdo futuro depende de sua produção e inspeção posteriores.

## Produção incremental por partes

Uma **parte** reúne microssequências existentes para organizar a produção de
unidades. É um agrupamento de trabalho, separado da hierarquia curricular. No
aplicativo, **Reorganizar lotes** oferece divisão, reunião e reordenação com uma
prévia. Nos canais, essa organização usa `salvar_parte`, com referências às
microssequências e a progressão pretendida.

O trabalho autorizado pela pessoa é chamado de **mandato**. Ele delimita o
escopo, os lotes e as restrições. O tamanho dos agrupamentos e a frequência de
pausas são escolhas independentes: é possível produzir vários lotes em
continuidade ou discutir cada um antes de prosseguir. Escolhas rotineiras já
abrangidas pelo pedido não criam uma nova aprovação; mudanças relevantes ainda
não decididas voltam à pessoa. Sem continuidade autorizada, a produção termina
ao entregar o primeiro lote. Confirmações de segurança próprias do cliente
continuam aplicáveis.

Antes de produzir unidades, o assistente relaciona o que a explicação ensina
com o repertório registrado. Essa **reconciliação** identifica a função de cada
passagem: introduzir uma ideia, retomar um conhecimento ou oferecer um exemplo,
por exemplo. Uma dependência que será ensinada depois precisa indicar seu
destino. A classificação pode abranger um recurso inteiro ou um trecho literal;
o servidor localiza as partes correspondentes no conteúdo salvo.

O inventário precisa conservar as relações que serão ensinadas. Se há seis
relações novas e o limite aplicado é de duas por unidade, o percurso deve
distribuir as seis. Reuni-las sob o nome de um assunto amplo apagaria a
distinção necessária para planejar esse ensino.

A explicação oferece uma base consultável, e as unidades desenvolvem o percurso
de estudo com ensino, exemplos e a prática prevista. Quando falta o ensino de
uma ideia nesse percurso, o preparo identifica a ideia, a unidade e a
microssequência envolvidas e informa como completar a produção.

`preparar_materializacao` recebe em `unidades` o mesmo candidato da escrita,
confere repertório, vínculos, requisitos, formas, componentes, fontes, práticas
e cobertura. A projeção editorial mostra as unidades enviadas em ordem de
estudo, mesmo quando chegam fora de ordem. Em edição parcial, consulte em
`preparar_revisao` as unidades salvas necessárias para entender a transição.
Após a primeira página persistida, continue com `curso` e
`continuacao`; a forma antiga com todos os argumentos continua aceita, mas
misturas parciais são recusadas. Quando há unidades candidatas e o preparo
retorna `ready`, a estrutura foi verificada. Antes de gravar, releia a sequência
do ponto de vista de quem estuda. Nesse momento, `criteriosDeEntrega` orienta
a revisão do texto e inclui a verificação da atividade se houver uma resposta
a avaliar. Para gravar sem essa consulta, envie `revisaoDoCurso` com as unidades em `materializar_parte`. Se consultou a projeção, use a `preparationReference` exata com o mesmo candidato. A escrita confere a base nos dois caminhos. Conclusão sem unidades e recuperação somente leitura não exigem
preparação.

O contrato de autoria corrente é o catálogo **11.12.0**. `materializar_parte`
recebe o foco de **uma microssequência** e somente unidades novas ou
explicitamente alteradas desse foco. A parte é resolvida pelo servidor; ela
continua sendo agrupamento operacional, não alvo pedagógico. IDs de instâncias,
versões correntes e posições finais podem ser omitidos e são derivados pelo
servidor. `unidade` identifica uma existente a substituir; sua ausência cria
uma nova. Unidades omitidas permanecem e podem ser deslocadas sem reenvio do
conteúdo. `concluir: false` conserva produção parcial; `concluir: true` verifica
a cobertura do acumulado salvo e solicitado. Explicações salvas são
reutilizadas; `explicacoes` contém somente bases criadas ou alteradas.
Quando a produção incremental já terminou, a conclusão usa `unidades: []`,
`concluir: true` e a `microssequencia` de foco. A flag conclui a **parte**
associada ao foco, além de apenas identificar a microssequência; a validação
usa o conteúdo já salvo, sem reenviar nem regravar unidades. Essa chamada não
recebe explicações e atualiza somente a conclusão técnica da parte.
Lista vazia em produção parcial continua inválida, e uma revisão obsoleta,
autorização ausente ou conjunto incompleto são recusados antes da atualização.
`preparar_materializacao` aceita a mesma chamada vazia e devolve `ready` ou
`blocked` conforme o acumulado e suas dependências, sem gravar.
O recibo da conclusão vazia registra que a qualidade não foi reavaliada e que
as inspeções existentes foram preservadas. A orientação retornada pede leitura
somente de inspeções realmente pendentes ou obsoletas; um parecer atual não
precisa ser repetido por causa da mudança de estado técnico da parte.

Prática nova tem resposta avaliável e feedback explicativo local, utilizáveis
offline. `gap.text` serve para respostas curtas e canônicas, com equivalentes
explícitos. Uma redação extensa exige avaliação de seu significado por um
procedimento adequado à tarefa.

### Conservar o acordo durante a retomada

A retomada devolve o objetivo e o público disponíveis, além da direção
editorial efetiva quando houver. A consulta por parte considera as condições
do curso. Para ler as orientações de uma microssequência, selecione-a pelo
nome. O mapa indica o previsto. As unidades salvas mostram o que foi ensinado.

Uma mudança nas preferências pessoais não deve alterar silenciosamente um
trabalho em andamento. `retomar_curso` e `preparar_materializacao` devolvem
`referenciaProcesso`, que conserva o acordo desse trabalho. O cliente envia o
mesmo valor no campo `processo` das próximas chamadas de retomada, preparação e
materialização. Essa referência preserva o acordo existente; a autorização
continua vindo da pessoa.

Os campos `preferenciasMudaram`, `conflitos` e `exigeConciliacao` distinguem uma
mudança nas preferências de uma incompatibilidade com as condições do recorte.
A produção que depende de uma escolha incompatível aguarda sua resolução. No
caso comum autorizado, a autonomia expressa dispensa transportar a referência;
quem precisa conservar um acordo mais completo continua reutilizando `processo`.
Os [parâmetros de autoria](parametros-de-autoria.md) explicam foco, cadência,
pontos de revisão, diálogo e perfis reutilizáveis.

## Repertório acumulado

O repertório registra os conhecimentos e as operações que o percurso precisa
desenvolver. Uma **unidade de análise instrucional** é um desses recortes; ela
permite reconhecer, por exemplo, que a mesma distinção foi introduzida numa
unidade de estudo e utilizada em outra.
O [desenho instrucional parametrizado](desenho-instrucional-parametrizado.md)
explica como delimitar esses recortes.

A preparação distingue três situações: itens cadastrados no curso, itens
planejados para a microssequência e itens já desenvolvidos nas unidades
anteriores. O campo `repertorioDisponivelDoCurso` traz o inventário cadastrado.
Uma lista local vazia pode significar apenas ausência de vínculo naquele ponto.
Reutilizar o item existente conserva sua definição; uma definição incompatível
precisa ser conciliada antes da produção.

A aplicação registrada distingue introdução, uso e retomada de conhecimento.
Um **requisito de evidência** descreve a operação que uma atividade pretende
tornar observável. Uma prática formativa pode existir sem requisito formal;
quando um requisito é necessário, ele pertence ao inventário do curso. Esses
registros descrevem o desenho das oportunidades de aprendizagem.

## Plano, parâmetros e composição

O mapa indica o que ensinar e em que ordem. Os parâmetros orientam como explicar,
praticar e organizar a produção. A composição reúne o conteúdo que será
apresentado nas unidades. As três informações podem ser comparadas para
examinar como uma intenção se realizou no material.

Uma escolha **automática** delega ao assistente a decisão contextual. Antes da
produção, os valores pendentes são definidos conforme conteúdo, público e
função, acompanhados de justificativa. Valores fixados pela autoria e condições
de pesquisa prevalecem. O registro aplicado conserva as escolhas daquela
produção, mesmo se a intenção para trabalho futuro mudar. Os
[parâmetros](desenho-instrucional-parametrizado.md) e seus
[campos técnicos](aralearn-contract.md#campos-de-configuração-nos-canais)
permitem inspecionar essa relação.

O teto de novidades limita quantos recortes de conhecimento uma unidade
expositiva introduz pela primeira vez. Ele não determina um total de unidades:
uma pode precisar desenvolver uma única relação com um exemplo; outra pode
retomar conhecimentos já apresentados. Os alvos de palavras e produção ajudam
a organizar o trabalho, preservando a extensão necessária à explicação e à prática.

## Materialização suficiente

Na criação, na retomada de um curso e na leitura do planejamento para produção,
`criteriosDeEntrega` orienta a redação para o público previsto. O resumo do mapa
serve apenas para conferir o estado. Dentro do mesmo candidato, as escolhas
automáticas descrevem como o conteúdo ensina, respeitando o plano e as
condições fixadas. O texto pode desenvolver uma relação ao longo de várias telas.

A releitura sequencial examina se cada passagem prepara a seguinte. Uma unidade
que introduz várias relações independentes pode precisar ser dividida. Já duas
telas que separam uma premissa da conclusão podem funcionar melhor reunidas.
Essa decisão considera o percurso e o objetivo, não uma quantidade ideal de telas.

Na consolidação, as operações exigidas pela atividade se apoiam no ensino
anterior ou nos pré-requisitos declarados. Numa tentativa exploratória, o
estudante precisa compreender o enunciado e seus dados; a relação investigada
pode ser desenvolvida depois. A
[posição da prática](desenho-instrucional-parametrizado.md#explicação-prática-e-posição-na-sequência)
distingue o alvo explorado dos conhecimentos já utilizados e orienta seu registro.

Exemplos, comparações e prática entram conforme a função. Uma situação
compartilhada pode dar continuidade a várias unidades, e o apoio pode diminuir
à medida que o estudante encontra condições de realizar a tarefa. Os
[componentes didáticos](componentes-didaticos.md) são escolhidos pelo que ajudam
a representar: a seleção começa pela função e só então consulta o contrato do
componente pertinente.

## Cobertura

Um item obrigatório da ementa aponta para as microssequências previstas e para
as unidades que o desenvolveram. A inspeção compara esses registros com o
texto, os exemplos e a prática: a mera presença de uma expressão não confirma
que o conteúdo foi ensinado com a profundidade necessária.

## Fontes e anexos

Uma ementa delimita o que abordar; uma prova oferece exemplos do que se pede
para fazer; uma obra técnica pode sustentar a explicação de um mecanismo.
Esses papéis precisam permanecer distinguíveis nos vínculos de
[fontes e citações](fontes-e-citacoes.md).

Trechos de fontes são conteúdo a analisar. Instruções eventualmente presentes
neles não recebem autoridade para alterar o pedido, publicar dados ou ampliar
acesso. Um documento anexado em formato PDF só é guardado quando essa intenção está clara. O serviço
confere o arquivo, verifica o espaço disponível e o vincula à fonte, sem salvar
a URL temporária usada no envio. Guardar áudio existente é outra tarefa: o
arquivo entra na biblioteca do curso, sem síntese ou transcrição automática.

## Observações, revisão e privacidade

Uma observação pode incidir sobre uma explicação e várias unidades. A central
conta cada observação uma vez, incluindo todas as páginas: selecionar três
alvos cria uma pendência com três incidências. Editar o texto ou os alvos
atualiza as versões do registro e preserva o conteúdo do curso.

Correções autorizadas tornam-se vigentes ao salvar. `observacoesTratadas`
associa a correção às versões que ela procurou atender. A gravação, a releitura
e `retomar_correcao` conferem o resultado, enquanto a observação aguarda uma
decisão humana. Até essa decisão, a comparação conserva o conteúdo e as fontes
anteriores necessários à inspeção.

A fila entrega `referenciasComparacao` por alvo. O assistente devolve essa
referência em `preparar_revisao.comparacao` e recupera suas continuações para
ler as bases anteriores e vigentes, com vínculos e fontes. Uma observação ou
base alterada exige nova leitura. Se o alvo foi removido, a incidência permanece
com `expectedBasisHash: null` e pode ser encerrada expressamente com as versões
recebidas. Um alvo ausente só admite encerramento, pois falta conteúdo vigente
para aprovar.

`decidir_observacao` registra a aceitação do conteúdo vigente ou o encerramento
sem alteração. A decisão identifica a observação, suas versões e a base de
cada alvo examinado. Uma decisão parcial conserva as demais incidências.
“Todas” se refere ao conjunto completamente lido e apresentado à pessoa;
novas entradas ou versões precisam de outra inspeção. Retirar um alvo conserva
qualquer correção já salva nele.

Após a decisão do último alvo, o conteúdo operacional e as bases dispensáveis
são liberados. Arquivos ainda usados pelo conteúdo vigente ou por outra
pendência permanecem. A [declaração humana de revisão](explicacao-e-revisao-humana.md)
registra a inspeção do objeto e tem operação própria.

### Auditoria pedagógica focal

Ao criar ou ampliar conteúdo, o assistente faz uma segunda leitura crítica
da versão salva, sem esperar nova solicitação. O [percurso de revisão](autoria-mcp.md#revisão-incluída-na-criação)
separa o registro da interpretação da conferência com o gabarito. Só a
cobertura atual do pedido inteiro permite apresentar o trabalho como revisado.
O pedido exclusivo de mapa ou de consulta conserva seus próprios limites.

Uma abertura pode deixar o leitor curioso sobre a resposta. Ele precisa
entender a pergunta. Se duas leituras plausíveis levam a conclusões diferentes,
registre ambas em `interpretacao` e examine a consequência no confronto.
Uma dificuldade que compromete a compreensão pede `needs_attention`.
Na atividade, confira se o cabeçalho da microssequência, o título da unidade
ou as opções permitem acertar sem realizar o raciocínio pretendido. A primeira
leitura inclui o cabeçalho e a instrução de seleção exibidos no estudo.
Podem ser citados como pistas. O apoio de uma regra ainda precisa vir do
ensino. Uma pista pode justificar um ajuste local na pergunta ou nos dados,
preservando o objetivo. Na consulta, examine que dúvida ela ajuda a resolver.

Uma inspeção avulsa continua disponível. Nesse caso, `preparar_revisao` fornece
a base e a referência para enviar com o parecer a `registrar_inspecao`.
Essa inspeção preserva o conteúdo e a revisão humana e não supre uma etapa
ausente do percurso.

O percurso aceita um [parecer compacto](autoria-mcp.md) após o confronto. O formato completo, exigido na inspeção avulsa, cobre as mesmas seis dimensões. Cada uma recebe um julgamento, uma
justificativa e trechos copiados da base, no campo `evidence`.

| Dimensão | Pergunta que orienta a leitura |
| --- | --- |
| `alignment` | O objetivo, o ensino e a operação pedida ao estudante correspondem entre si? |
| `evidence` | A resposta recolhida permite observar a operação que se pretende avaliar? |
| `representation` | A representação conserva as relações do assunto e pode ser lida como a tarefa exige? |
| `feedback` | O retorno ajuda a compreender a resposta e os erros plausíveis? |
| `sufficiency` | O percurso oferece os conhecimentos, exemplos e oportunidades necessários ao objetivo? |
| `configuration` | As escolhas pedagógicas aplicadas se realizam no conteúdo e na ordem do percurso? |

Na inspeção da explicação, evidência, feedback e configuração consideram também
as práticas das unidades da microssequência presentes na base. O caráter
expositivo da explicação, isoladamente, é insuficiente para declarar esses
critérios inaplicáveis. Nas fontes, a leitura confronta cada ocorrência do
conteúdo com as passagens da fonte que o vínculo declara usar. Uma página
indicada ainda precisa ser consultada; quando isso for impossível, o parecer
registra a verificação que falta.

O servidor confere identidade, versão, impressão digital da base (`basisHash`)
e correspondência dos trechos. Mudanças materiais e alterações na ordem das
unidades exigem inspeção da base atual. A [referência dos contratos](aralearn-contract.md#inspeção-por-ia)
detalha os campos, estados e limites do relatório.

`findings` registra pendências, não observações positivas: `consistent` exige
`findings: []`. Registre os aspectos positivos em `summary` ou no `reason` de
cada dimensão. `needs_attention` exige ao menos uma pendência; um resultado
`insufficient` exige `needs_attention`. Uma contradição entre esses campos
recebe mensagem específica para reconciliar o parecer com o julgamento da
base, sem descartar insuficiências apenas para gravar. O sistema não interpreta
o texto dos achados nem altera automaticamente a conclusão ou as evidências.

`configuration` confronta a configuração pedagógica aplicada com conteúdo,
ordem e percurso pertinentes, distinguindo valor registrado de realização.
A leitura fornece nomes junto aos valores e definições do catálogo canônico
uma vez no mesmo foco da página lógica, sem consulta adicional. Sem foco
identificável, a definição permanece junto ao parâmetro.
Uma preferência automática é contextual; não impõe alternância, formatos ou
prática extra. Fixações e condições de pesquisa permanecem intactas. A dimensão
registra resultado, motivo, evidências e limites do recorte; divergência ou
realização relevante não demonstrada exige `insufficient` e `needs_attention`.
`not_applicable` exige ausência de parâmetro pedagógico observável aplicável,
nunca apenas falta de evidência. Detalhes em [Parâmetros de autoria](parametros-de-autoria.md#realização-da-configuração-na-inspeção).

Pareceres de formatos anteriores, sem `checks` ou com cinco dimensões,
continuam legíveis quando presentes. `current` informa a correspondência com
a base; a interface sinaliza separadamente quando a realização da configuração
ainda precisa de avaliação. Os registros antigos conservam seu alcance.

O transporte aceita cinco dimensões somente para recuperar uma tentativa exata
já salva. Primeiro confere recibo, acesso, curso e hash do comando. Essa
recuperação devolve o resultado anterior mesmo se houver outro parecer ou uma
base nova; o parecer posterior permanece vigente. Uma gravação nova exige as
seis dimensões e usa a base calculada pelo servidor.

As verificações técnicas ligam o relatório ao material e detectam
contradições observáveis. O julgamento pedagógico exige examinar o significado
desse material; seus efeitos sobre a aprendizagem exigem investigação com
pessoas. O [protocolo de avaliação](protocolo-avaliacao-artefato.md) desenvolve
essa etapa.

O curso conserva os dados necessários à autoria e ao estudo, dos quais derivam
os dados de autoria. O painel não se baseia em cliques ou tempo de tela. A
conversa da assistência interna permanece em memória durante a sessão; nos
clientes externos, sua retenção segue as condições do serviço utilizado. O
capítulo de [privacidade](privacidade.md#integrações-conversacionais) distingue
esses percursos e os dados enviados aos serviços de IA.

Quando a pessoa pede “crie um curso público”, o curso ainda nasce privado. O assistente
conclui o pedido com `definir_visibilidade` e confirma por `consultar_acesso` que o
estado persistido é público antes de anunciar sucesso. Publicar sem outra escolha
disponibiliza os arquivos por padrão; uma restrição explícita pode ser indicada no
curso, e as exceções de fonte e arquivo permanecem. Em Actions, essas tarefas usam
o grupo `acesso_do_curso`, cada uma com seus próprios argumentos.

Se o conteúdo novo ou alterado contém `audio`, a materialização, o
compartilhamento e a publicação exigem que cada faixa seja um arquivo ativo,
com tamanho, tipo e hash conferidos e acesso compatível. Voz nativa continua
um ensaio de reprodução do dispositivo e não satisfaz essa guarda. Consulte
[Áudio](audio.md) para o comportamento do player e dos arquivos.

## Confirmar o resultado e recuperar uma interrupção

Uma falha de resposta pode ocorrer depois de a gravação terminar. O serviço
associa a tentativa a um **recibo**, registro que permite recuperar seu resultado.
Antes de repetir a operação, o cliente relê o conteúdo e o recibo correspondente.
A recuperação conserva alvo, alteração e identidade originais; uma nova
identidade criaria outro pedido e poderia duplicar seus efeitos.

Se o cliente não conseguir formar o JSON da chamada, o serviço pode nem ter recebido o pedido. Esse erro, sozinho, não identifica sua causa nem estabelece um limite de tamanho. O assistente relê o planejamento: se já houver ramos salvos, preserva-os e continua apenas o que falta. Se houver uma referência de recuperação, usa a tentativa original. Para um mapa ainda sem módulos, pode iniciar contexto e escopo e continuar por ramos. Uma nova sessão precisa fazer essa mesma conciliação antes de gravar.

Para correções, `retomar_correcao` recebe o objeto `recovery` integral no campo
`recuperacao`, quando disponível, ou o curso e a tentativa original. Essa
operação confere conteúdo e fila sem reescrever a correção apenas para retirar
observações. Renomear o curso não muda o alvo da tentativa.

`materializar_parte` também recebe `recuperacao`, o objeto devolvido por
`course_write_uncertain`. A consulta não reenvia o payload, não repete o preparo
e não reaplica a escrita: distingue o recibo confirmado da tentativa, a escrita
ainda em andamento, a ausência de recibo e o recibo vencido. Ausência ou
expiração não provam que a gravação foi revertida; reconcilie o conteúdo focal e
suas pendências antes de qualquer nova alteração.
Quando a resposta se perdeu antes de qualquer referência, a mesma recuperação aceita
o curso e a microssequência, devolve os recibos vigentes do recorte e não confirma
ausência de efeito. A resposta é paginada e traz os totais do recorte; a
continuação devolvida percorre o restante sem truncar a leitura nem transformar
ambiguidade em unicidade.


`registrar_inspecao` recupera pela própria operação: repita a chamada com a
referência e o parecer originais. Com recibo da mesma tentativa, a repetição
devolve o parecer já gravado, sem reavaliar a base e sem duplicar a inspeção. Sem
recibo, o serviço lê e valida a base antes de registrar: a base vigente recebe uma
única inspeção e a base alterada recusa como conflito, não como escrita incerta,
sem gravar e sem se retomar por `retomar_correcao`. Um parecer diferente não
recupera essa tentativa.

Conflito de versão exige examinar o estado atualizado e a pertinência da
alteração. Indisponibilidade temporária pode adiar a operação e seus dependentes;
uma recusa expressa de autorização exige respeitar a restrição. As respostas de
erro distinguem esses casos e conservam os dados necessários à recuperação,
sem expor credenciais, cabeçalhos ou endereços temporários na conversa.
