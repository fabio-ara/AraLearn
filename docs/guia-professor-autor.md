# Guia da pessoa autora

O AraLearn permite criar um curso a partir de um tema, de uma ementa, de apresentações ou de outros materiais. A inteligência artificial (IA) ajuda a desenvolver a proposta; você define a finalidade, examina o que foi produzido e decide o que precisa mudar. A criação mais ampla ocorre em um assistente conectado, e o próprio Estudo oferece edição direta de unidades, explicações e estrutura.

Não há uma área separada de Autoria. O curso próprio aparece em **Estudo**, onde pode ser lido, estudado e editado pelo proprietário. O seletor **Perfil** abre um espaço reservado e sem coleta de dados.

## Começar um curso

Na tela de Estudo, use o botão **Criar curso privado**, informe título e objetivo e confirme. O curso começa privado. Outra possibilidade é pedir a criação em uma conversa conectada, pela tarefa `criar_curso`. O resultado devolve um link `#/estudo/...` para abrir o curso no aplicativo.

Antes de pedir a produção, defina para quem o curso será feito e o que essa pessoa deverá compreender ou conseguir fazer. Inclua também o ponto de partida que pode ser assumido e os materiais que delimitam o assunto.

Por exemplo, “redes para iniciantes” ainda deixa decisões abertas. “Adultos que usam computador, mas nunca estudaram redes precisam explicar como uma mensagem sai de um notebook e chega a um serviço” delimita melhor o ponto de partida e a finalidade. Outras condições, como acessibilidade, idioma ou uma exigência de pesquisa, também interferem no trabalho. O assistente pode pedir esclarecimento quando uma decisão ausente alterar o curso.

## Aprovar o mapa curricular

O mapa distribui o assunto pelos níveis do curso e relaciona os objetivos das microssequências. A ordem deve preparar os conhecimentos que cada etapa utilizará.

O planejamento é consultado pelo assistente conectado. Use `consultar_planejamento` para ler a árvore completa, um foco ou o resumo com a referência vigente. A tarefa `salvar_mapa_curricular` grava o rascunho, e `salvar_ramo_curricular`, `mover_ramo_curricular`, `duplicar_ramo_curricular` e `remover_ramo_curricular` constroem ou ajustam recortes. Abra no Estudo os links devolvidos para conferir a ordem e a continuidade.

Confira se os assuntos obrigatórios aparecem, se a ordem prepara o que vem depois e se cada objetivo tem profundidade suficiente. Quando uma relação necessária ficou implícita, peça que seja desenvolvida. A aprovação de `aprovar_mapa_curricular` se refere à base salva que você inspecionou e não é deduzida de uma continuação.

Você também pode autorizar expressamente a produção sem aguardar a aprovação curricular, com `autonomo: true` naquela tarefa. Nesse caso, o mapa permanece em rascunho e a produção segue dentro do pedido autorizado. Aprovar o mapa, produzir conteúdo e declarar revisão continuam decisões diferentes.

## Trabalhar com fontes

Uma ementa pode definir o que ensinar; uma prova pode mostrar como um conhecimento é solicitado; uma obra de referência pode fundamentar a explicação. Confira esses papéis no uso concreto. Uma questão de prova usada para escolher atividades conserva esse papel e só fundamenta uma afirmação quando seu conteúdo oferece base para ela.

Com conexão, abra **Ações deste curso**, opção **Fontes e arquivos** para consultar e manter fontes, âncoras, documentos PDF, vínculos e disponibilidade. A tarefa `manter_fonte` faz o mesmo pelo assistente, e `incorporar_pdf_como_fonte` guarda um documento anexado à conversa. O limite é de 20 MiB por arquivo, e os documentos compartilham a cota do curso com o áudio.

As referências da explicação são consultadas com a base compartilhada. Uma afirmação desenvolvida numa unidade recebe nessa unidade seu próprio vínculo, mesmo quando utiliza a mesma obra. Ao mudar uma afirmação, confira se o trecho citado ainda a sustenta. [Fontes, citações e referências](fontes-e-citacoes.md) explica as regras.

## Acompanhar ideias ao longo do percurso

Para planejar uma sequência, é preciso distinguir o que será ensinado pela primeira vez do que já pode ser utilizado. O **repertório acumulado** registra esses conhecimentos e seu desenvolvimento ao longo das unidades. Na produção, cada uso identifica uma introdução, a mobilização de conhecimento anterior ou uma retomada deliberada. O [modelo didático](modelo-didatico.md) explica essa análise.

Uma relação pode exigir mais de uma unidade. Se a primeira apresenta origem e destino de uma mensagem, uma unidade seguinte pode retomar esses papéis para explicar sua inversão na resposta. No registro autoral, esse segundo uso aparece como retomada do conhecimento já introduzido.

O limite de ideias novas por unidade orienta quantos conhecimentos serão apresentados pela primeira vez. A atividade também pode mobilizar conhecimentos anteriores. A adequação dessas escolhas depende da leitura da sequência e da profundidade exigida pelo objetivo.

## Ajustar o desenho

As escolhas de desenho pertencem ao curso e aos seus objetos. O assistente as consulta por `consultar_configuracao` e pode fixar valores, delegar parâmetros automáticos ou restaurar herança no escopo escolhido com `ajustar_configuracao`. As tarefas de componentes e repertório complementam o desenho com `ajustar_componentes`, `ajustar_orientacao`, `manter_unidade_analise`, `manter_requisito_evidencia` e as tarefas de vínculo e aplicação.

A **intenção corrente** orienta o próximo trabalho. A **configuração aplicada** conserva as escolhas efetivamente usadas ao produzir uma unidade. Mudar a intenção não reescreve as unidades existentes; aplicar ao conteúdo é uma operação própria, com escopo e impacto declarados. O [desenho instrucional parametrizado](desenho-instrucional-parametrizado.md) explica o catálogo e os alcances.

Uma escolha pode ser fixada para o curso ou um recorte, herdada ou delegada ao assistente como **Automático**. No modo automático, o assistente escolhe o valor conforme o conteúdo e registra o motivo antes da produção. Condições de pesquisa prevalecem quando se aplicam ao mesmo contexto.

Não existem perfis de autoria reutilizáveis nem parâmetros manuais pessoais salvos na conta. Cada tarefa usa o processo e o mandato correntes do trabalho, ou uma autonomia expressa para aquele curso. O [processo por tarefa](parametros-de-autoria.md) descreve essa fronteira.

## Produzir em partes

A produção pode ser coordenada em **partes**, conjuntos de microssequências escolhidos para uma etapa de trabalho. O mapa continua responsável pela estrutura curricular. A tarefa `salvar_parte` divide, reúne ou reordena partes dentro do mandato corrente; `materializar_parte` grava as unidades e `preparar_materializacao` permite conferir a estrutura antes de gravar.

Não há mais uma tela de Planejamento com controles de parâmetros ou lotes. O assistente conectado recebe o mandato da tarefa, conduz a produção e devolve links para inspeção no Estudo. Você pode autorizar a continuidade de um recorte ou usar `autonomo: true` quando o curso precisa seguir com o mapa em rascunho.

Antes de produzir as unidades, o assistente confere quais conhecimentos a explicação desenvolve, quais o percurso precisa ensinar e que práticas correspondem aos objetivos. A produção pode avançar em etapas, preservando as unidades existentes e alterando apenas as indicadas. [Fluxos, instruções e contratos](fluxos-prompts-e-contratos.md#produção-incremental-por-partes) apresenta os mecanismos.

## Produzir unidades coerentes

Uma unidade precisa desenvolver uma relação ou propor uma tarefa compreensível. Um resumo que apenas nomeia conceitos pode deixar o leitor sem saber como eles se relacionam. Repartir uma explicação simples em muitas telas também pode obrigá-lo a reconstruir sozinho o raciocínio.

Se um conhecimento necessário foi assumido como pré-requisito, torne esse ponto de partida explícito. Os demais conhecimentos exigidos pela tarefa precisam ser desenvolvidos no percurso. Começar por uma situação concreta pode mostrar o problema que a nomenclatura ajuda a descrever: primeiro observar quem envia uma mensagem, depois nomear origem e destino.

Quando uma tarefa tem vários passos, um exemplo resolvido pode mostrar o raciocínio. Em outra atividade, parte desse apoio pode ser retirada para que o estudante complete os passos. A sequência deve permitir acompanhar a relação entre ensino e prática, desenvolvida no [modelo didático](modelo-didatico.md).

## Escolher componentes e prática

Os **componentes didáticos** são as formas que o aplicativo usa para apresentar conteúdo ou receber respostas, como parágrafo, tabela e atividade de lacunas. O [catálogo de componentes](componentes-didaticos.md) explica suas possibilidades.

Escolha a representação pelo que o estudante precisa examinar. Uma tabela ajuda a comparar dados lado a lado; um diagrama pode tornar uma relação espacial visível. A atividade deve solicitar uma operação pertinente ao objetivo e oferecer um retorno explicativo, também chamado de **feedback**, sobre a resposta.

As atividades disponíveis usam escolhas, lacunas e ordenação. Descreva o alcance da resposta de acordo com a tarefa, inclusive quando ela combina várias decisões. A prática pode preparar uma explicação, examinar uma distinção ou mobilizar conhecimentos depois dela.

## Inspecionar e ajustar no aplicativo

Abra o curso próprio em Estudo. A navegação percorre curso, módulos, lições, microssequências e unidades. O proprietário encontra **Visualizar**, **Editar** e **Assistência por IA** no contexto da unidade.

Em **Editar**, os campos textuais permitidos pelo componente ficam editáveis. Ajuste título ou trecho, use **Desfazer** e **Refazer** no rascunho e salve ou cancele. O salvamento valida o componente e conserva fontes, vínculos e estrutura. Uma falha incerta mantém o mesmo pedido para confirmação antes de outra alteração.

Na **Explicação**, **Editar explicação** altera o título e os campos textuais disponíveis. Use **Salvar explicação** ou **Cancelar edição**. As ferramentas de consulta ficam indisponíveis durante a edição; um componente não editável continua apenas para leitura.

Nos níveis superiores, **Editar** permite alterar título, objetivo e ordem dos elementos filhos. A edição estrutural e a edição textual pertencem ao proprietário. Quem tem apenas acesso ao estudo pode ler, responder e registrar observações.

Links devolvidos pelos canais conectados abrem diretamente uma unidade ou a explicação no Estudo. Se o endereço apontar para algo indisponível ou sem autorização, o aplicativo informa o problema sem selecionar outro curso. O [uso do aplicativo](uso-do-app.md#editar-uma-unidade-no-próprio-conteúdo) reúne os controles.

## Revisar como estudante

Percorra o conteúdo na ordem, assumindo somente os conhecimentos prévios declarados para o público. Confira o que cada tarefa pressupõe, como a sequência desenvolve esses conhecimentos e onde uma tentativa exploratória receberá seu ensino posterior. Observe também as transições e a introdução do vocabulário. Consulte a explicação para avaliar se oferece desenvolvimento suficiente para consulta autônoma.

Use o objetivo como referência: o conteúdo oferece condições para realizar aquela tarefa? Os exemplos mostram o raciocínio? A prática solicita a operação pretendida? Para um objetivo de justificar, selecionar uma justificativa pronta e escrever uma justificativa própria são evidências diferentes.

Depois da inspeção, declare a revisão por uma tarefa autorizada, como `declarar_revisao`, sobre a explicação ou unidade salva que você examinou. Retirar a declaração é uma operação separada. Edição, correção e declaração de revisão conservam registros próprios. Uma mudança material pode desatualizar a revisão anterior e exigir nova inspeção, conforme [Explicação e revisão humana](explicacao-e-revisao-humana.md#revisão-independente-por-objeto).

## Observar e corrigir

Você pode voltar a um ponto do curso e registrar o que precisa mudar. Observações de estudantes chegam pela unidade e podem ser acompanhadas pelo proprietário. Na conversa conectada, `registrar_observacao` e `editar_observacao` mantêm uma observação autoral que pode abranger a explicação e várias unidades; `consultar_observacoes` recupera os registros.

Para corrigir, leia o alvo e o contexto afetado, aplique a correção autorizada com `aplicar_correcoes` ou pela edição direta no Estudo, e releia o resultado. A tarefa `preparar_revisao` conduz a leitura e o confronto; `registrar_inspecao` guarda o parecer de IA sobre a base lida; `decidir_observacao` registra a decisão humana expressa de aceitar o conteúdo vigente ou encerrar a observação sem alteração.

O parecer de IA, a declaração de revisão humana e a origem de cada edição são registros distintos. A [revisão e correções](auditoria-de-conformidade-instrucional.md) detalha os seis critérios de inspeção e a recuperação de respostas incertas.

## Compartilhar estudo e arquivos

Com conexão, abra **Ações deste curso**, opção **Compartilhar curso**. O curso pode ser privado, compartilhado com pessoas determinadas ou público. Disponibilizar o curso e permitir acesso aos arquivos associados são decisões distintas; as fontes e seus arquivos podem ter regras próprias em **Fontes e arquivos**.

O proprietário também pode escolher se quem estuda recebe todo o conteúdo salvo ou somente o conteúdo com revisão atual. A política de revisão não altera visibilidade, concessões nem acesso aos arquivos.

A pessoa que recebe acesso pode estudar e enviar observações. Editar o original pertence ao proprietário, e criar uma cópia depende de permissão própria. Veja [como conceder e revogar acesso](uso-do-app.md#conceder-e-revogar-acesso) e as regras dos arquivos em [Fontes, citações e referências](fontes-e-citacoes.md#referências-no-estudo).

<a id="usar-analytics-em-pesquisa"></a>

## Usar dados de autoria em pesquisa

A análise do estado salvo pode ser consultada pelas tarefas `exportar_autoria` e `comparar_cursos` do assistente conectado. A exportação reúne conteúdo literal, fontes, bases explicativas, configuração aplicada e indicadores de intervenções. Não há mais um painel **Dados de autoria** na interface principal.

Esses dados descrevem o processo de autoria e o material produzido. Para estudar aprendizagem, a pesquisa precisa reunir evidências próprias do uso e do desempenho dos estudantes. Uma comparação define a pergunta, o que varia e o que permanece equivalente entre as condições. O [guia de pesquisa](guia-pesquisador.md) e a [análise de autoria](analytics-instrucionais.md) desenvolvem esses limites.
