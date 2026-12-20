# Criar e revisar cursos por conversa

Uma conversa pode ajudar a transformar materiais em curso e a discutir mudanças no que já foi produzido. O assistente trabalha fora do AraLearn; o curso permanece no aplicativo para que você inspecione a estrutura, o conteúdo e as fontes. Também é possível editar diretamente no Estudo, pelo proprietário, os textos de uma unidade e da explicação.

Para consultar ou alterar esse curso, a aplicação de conversa precisa de uma conexão autorizada. O [Model Context Protocol (MCP)](autoria-mcp.md) permite que uma aplicação compatível descubra as 49 tarefas disponíveis no AraLearn e as execute. O canal de [OpenAPI e Actions](autoria-actions.md) oferece as mesmas tarefas em 28 operações, a partir de uma descrição padronizada do serviço. Os guias de cada canal explicam a conexão, a autorização e as aplicações verificadas.

## Comece pelo contexto que muda o desenho

Descreva o público e o que ele deverá compreender ou conseguir fazer. Em seguida, indique os conhecimentos de partida e o assunto que precisa ser coberto. Por exemplo:

> Quero criar um curso privado sobre comunicação em redes para adultos que usam computador, mas nunca estudaram redes. Ao final, devem explicar como uma mensagem sai de um notebook e chega a um serviço. Quero começar pelas situações concretas e ensinar a terminologia necessária. Prepare uma proposta de organização para eu conferir no aplicativo antes de produzir as unidades.

Se houver uma ementa ou outro material obrigatório, acrescente-o e diga seu papel. Ele pode delimitar o assunto, fundamentar uma explicação ou oferecer casos para as atividades. As [diferenças entre esses usos das fontes](fontes-e-citacoes.md) ajudam a atribuir cada afirmação ao material que efetivamente a sustenta.

Informe também restrições que mudem o trabalho, como acessibilidade, idioma ou uma condição de pesquisa. Descreva a experiência do público do curso, que pode diferir da sua.

Não há perfis nem parâmetros manuais pessoais de autoria salvos na conta. Cada tarefa recebe seu processo e seu mandato no próprio pedido, considerando a conta, o curso e as condições atuais. Combine até onde o assistente continuará e em quais pontos deseja examinar propostas ou resultados. O [processo por tarefa](parametros-de-autoria.md) explica a diferença entre mandato, configuração do curso e autonomia expressa.

## Desenvolva o mapa e as bases explicativas

O assistente propõe um mapa que distribui o curso em vários níveis. Nesse conjunto, cada **microssequência didática** desenvolve um objetivo delimitado por meio de unidades de estudo relacionadas. O [guia da pessoa autora](guia-professor-autor.md#aprovar-o-mapa-curricular) explica como avaliar a organização completa.

O exemplo a seguir apresenta um trecho ilustrativo do mapa. Os itens abaixo de cada lição são microssequências; os demais assuntos do curso precisam estar representados na proposta completa.

> Módulo 1 — Acompanhar uma comunicação \
> Lição 1 — Meios, mensagens e participantes \
> • Meios pelos quais uma mensagem pode passar \
> • Quem envia e quem recebe uma mensagem \
> Lição 2 — Do pedido à resposta \
> • O pedido de uma informação a um serviço \
> • A inversão dos papéis na resposta

Abra o link \`#/estudo/...\` devolvido pelo assistente e confira a proposta no Estudo. A síntese da conversa orienta essa leitura. Você pode pedir uma mudança localizada:

> Na primeira lição, quero distinguir mensagem, origem e destino antes de apresentar os meios de transmissão. Na segunda, use o mesmo caso de comunicação para desenvolver a inversão dos papéis na resposta. Preserve os demais assuntos e me mostre o mapa atualizado.

Volte ao aplicativo e confira se a mudança corresponde ao pedido. Quando o trabalho combinado incluir revisão curricular prévia, aprove a versão salva do mapa que você examinou. Você também pode autorizar expressamente a produção do curso sem aguardar essa aprovação com \`autonomo: true\`. Nessa modalidade, o mapa permanece em rascunho e a autorização delimita o que o assistente pode produzir. A aprovação do mapa e a declaração de revisão do conteúdo continuam dependendo de decisões próprias sobre o material inspecionado.

A **explicação** desenvolve o conteúdo de uma microssequência e suas fontes. Pode ser produzida antes das unidades, inclusive enquanto o mapa ainda está em rascunho. Um pedido como “desenvolva primeiro a explicação sobre origem, destino e mensagem, com as fontes que sustentam cada relação” permite trabalhar a base antes de decidir sua apresentação em unidades. Veja [Explicação e revisão humana](explicacao-e-revisao-humana.md).

<a id="produza-em-partes-e-lotes-manejáveis"></a>

## Organize a produção em partes e lotes

Quando o trabalho inclui unidades, a produção é organizada em **partes**. Cada parte reúne microssequências para uma etapa de autoria; o mapa continua responsável pela estrutura do curso. Um **lote** reúne as partes a preparar no mesmo intervalo autorizado. Cada parte conserva seu resultado de produção e pode ser conferida separadamente.

Combine uma etapa que consiga inspecionar. No exemplo anterior, a primeira parte poderia cobrir a comunicação entre dois dispositivos e a inversão dos papéis na resposta. Antes da produção, peça uma proposta de sequência:

> Para esta parte, proponha como alternar explicação e prática. Quero começar por uma mensagem concreta, identificar quem envia e quem recebe e terminar com outro caso. Agrupe na mesma unidade os trechos que só fazem sentido juntos.

Examine a proposta e ajuste o que altera a experiência de estudo. Quando estiver adequada, autorize a produção daquele escopo. Você também pode combinar que o assistente avance até determinado ponto de inspeção; essa autorização continua válida durante o intervalo definido.

Depois da produção, abra o conteúdo salvo pelo link devolvido. Confira o percurso completo das atividades e suas fontes antes de declarar a revisão. Você também pode corrigir diretamente os textos permitidos de uma unidade ou da explicação no Estudo. Se uma etapa tiver sido interrompida, peça ao assistente que releia o curso e continue somente o que ficou pendente.

## Transforme decisões em pedidos específicos

O [guia da pessoa autora](guia-professor-autor.md#produzir-unidades-coerentes) desenvolve as decisões didáticas. Na conversa, descreva o problema observado, a mudança desejada e o que deve ser preservado.

### Desenvolva a progressão

Peça que a sequência considere o que já foi ensinado. “Explique isso para iniciantes” é um pedido amplo. Identificar a lacuna dá uma direção verificável: “A unidade usa a palavra interface antes de mostrar o ponto de conexão do dispositivo; desenvolva essa relação antes da atividade”.

O **[repertório](modelo-didatico.md#análise-instrucional-e-parâmetros-locais)** do curso permite acompanhar quando uma ideia foi introduzida, quando é utilizada e quando recebe uma retomada deliberada. Compare esse registro com o texto. Se o resultado ficou denso, indique qual relação exige desenvolvimento. Se ficou fragmentado, identifique os trechos que só fazem sentido juntos. Um pedido pode conservar o conteúdo e mudar sua distribuição:

> As duas primeiras unidades apresentam partes do mesmo exemplo. Reúna o desenvolvimento desse exemplo numa única unidade e mantenha uma atividade depois dela. Preserve as fontes e o objetivo.

Um alvo de palavras ajuda a ajustar a extensão, preservando o desenvolvimento necessário para alcançar o objetivo.

### Relacione representação e prática

Explique o que deseja tornar visível: comparar estados, seguir um percurso ou justificar uma escolha. Por exemplo, “uma tabela deve permitir comparar quem envia e quem recebe no pedido e na resposta” indica a função que orientará a representação.

O assistente pode escolher entre os [componentes didáticos](componentes-didaticos.md) disponíveis. Ao pedir uma atividade, informe o que a pessoa deverá fazer com o conhecimento. Identificar a origem de uma mensagem, prever o destinatário e explicar por que os papéis mudam são tarefas diferentes.

Peça a consulta das opções adequadas à função pretendida. Quando essa consulta tiver várias páginas, sua leitura precisa ser completada antes da escolha. Compare as alternativas pelo raciocínio que ajudam a mostrar. Os [detalhes da consulta](autoria-mcp.md#tarefas-disponíveis) orientam o cliente conectado.

Confira se a representação cumpre sua função e se o texto ensina a lê-la. Numa atividade de aplicação, o percurso deve ter preparado os conhecimentos exigidos. Numa tentativa exploratória anterior à explicação, o enunciado precisa ser compreensível e o ensino posterior deve desenvolver o conteúdo explorado. Peça que o retorno da resposta explique o raciocínio pertinente. O [guia autoral](guia-professor-autor.md#escolher-componentes-e-prática) relaciona essas escolhas ao desenho do curso.

### Confira fontes e correções

Para incorporar um documento ao curso, envie o arquivo em formato PDF e peça expressamente seu armazenamento como fonte. Um material destinado apenas à conversa permanece fora do curso salvo. Para uma referência já cadastrada, peça a consulta pelo título e confira a obra e a passagem utilizada.

Quando uma afirmação estiver duvidosa, peça a conferência da relação: “Leia o trecho indicado e mostre como ele sustenta esta explicação”. O cadastro bibliográfico ajuda a localizar a obra; a revisão examina o que foi lido e como foi usado.

Percorra o conteúdo na ordem e consulte a explicação quando precisar. O [roteiro de inspeção autoral](guia-professor-autor.md#revisar-como-estudante) ajuda a conferir os conhecimentos de partida, a continuidade e a relação entre ensino e prática.

Ao encontrar um problema, descreva o efeito sobre a compreensão e delimite o que deve ser preservado. Por exemplo: “A inversão dos papéis na resposta ficou implícita; desenvolva essa relação e preserve a atividade e as fontes”.

## Retome e revise depois

Na conversa atual ou em outra conversa com o assistente conectado, indique o curso e a explicação ou unidade que deseja discutir. Peça a leitura do conteúdo salvo e do contexto necessário antes da proposta. Esse estado permite retomar o trabalho sem depender da reprodução da conversa anterior.

Uma proposta de correção deve identificar o que será alterado e os pontos usados apenas como contexto. Depois da alteração autorizada, volte ao curso para conferir o resultado. O [fluxo de observações](observacoes-pedagogicas.md#da-observação-à-revisão) explica como uma contribuição é vinculada à correção e quando permanece pendente.

Se a resposta se perder depois de uma alteração, peça primeiro que o assistente verifique se aquele envio já foi gravado. Essa conferência evita aplicar a mesma mudança duas vezes. [Solução de problemas](solucao-de-problemas.md) apresenta a recuperação e encaminha aos detalhes dos canais.

Quando tiver inspecionado uma explicação ou unidade, declare a revisão pela tarefa \`declarar_revisao\` no canal conectado, com uma escolha expressa. A marca fica vinculada à versão salva que você examinou. Corrigir o texto, inclusive pela edição direta no Estudo, registra uma alteração; declarar revisão registra sua decisão após examinar o resultado.
