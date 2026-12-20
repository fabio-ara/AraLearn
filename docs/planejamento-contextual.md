# Planejamento e decisões no objeto corrente

O planejamento de um curso fica salvo no AraLearn como um mapa curricular em níveis, do curso às microssequências e unidades. Ele pode ser consultado, construído e ajustado pelo assistente conectado por MCP ou Actions. Não há mais uma tela separada de **Planejamento** no aplicativo; o Estudo abre o conteúdo salvo e os links devolvidos pelas tarefas.

O [modelo didático](modelo-didatico.md) explica os níveis e as relações da organização curricular. As **partes** agrupam microssequências para coordenar a produção e permanecem separadas da hierarquia curricular. O laço entre planejamento, autorização e produção é descrito no [guia da pessoa autora](guia-professor-autor.md#aprovar-o-mapa-curricular).

## Examinar e ajustar o mapa

A leitura do planejamento ocorre pela tarefa `consultar_planejamento`. Ela devolve o mapa completo por continuação, um foco específico ou um resumo com a situação e a referência vigente. O assistente deve percorrer a continuação até o fim quando a decisão depende do mapa inteiro.

A construção pode começar por `salvar_mapa_curricular`, que grava o rascunho com objetivo, cobertura e módulos, e continuar por `salvar_ramo_curricular`. As tarefas `mover_ramo_curricular`, `duplicar_ramo_curricular` e `remover_ramo_curricular` atuam em um ramo e seus descendentes; `reordenar_unidades` altera a ordem das unidades de uma microssequência. Referências humanas permitem localizar os objetos por título, posição ou referência devolvida pela leitura anterior.

A resposta de `salvar_mapa_curricular` informa a revisão do curso, a situação do mapa e a referência para aprovação. Se a resposta se perder, `consultar_planejamento` com resumo recupera a confirmação sem reaplicar a escrita. A leitura de um ramo preserva os campos omitidos e os descendentes.

## Aprovação da versão inspecionada

A aprovação se refere ao mapa salvo que a pessoa examinou. A tarefa `aprovar_mapa_curricular` recebe a referência opaca da versão lida e registra a decisão humana explícita. A aprovação não é deduzida de uma continuação, de uma escrita anterior nem de um parecer de IA.

No fluxo padrão, a produção de unidades aguarda o mapa aprovado. Uma autorização expressa com `autonomo: true` permite produzir com o mapa em rascunho para aquele curso; a declaração de aprovação permanece ausente e o estado do mapa continua visível. O mandato da tarefa e a aprovação são verificados separadamente.

## Processo, configuração e aplicação

As escolhas de configuração pertencem ao curso e aos escopos curriculares. A tarefa `consultar_configuracao` compara o solicitado e o aplicado; `ajustar_configuracao` fixa valores, delega parâmetros automáticos ou restaura herança em um lote atômico. O [processo por tarefa](parametros-de-autoria.md) explica por que não há perfis nem parâmetros manuais pessoais salvos na conta.

Planejar uma ideia e utilizá-la numa unidade são registros diferentes. Uma microssequência pode ter explicação e intenção definidas antes de possuir unidades. Quando uma unidade é produzida, seu registro de aplicação identifica as escolhas realizadas e a base que sustentou aquela produção.

Depois de uma alteração por conversa, abra o link `#/estudo/...` devolvido no Estudo para conferir o resultado salvo, ou peça ao assistente a leitura atual do recorte. O aplicativo não troca um endereço indisponível por outro curso.

## Verificação

Os [testes das tarefas estruturais](../tests/runtime/course-human-structure-tasks.test.js) examinam a criação e a movimentação de ramos; os [testes do servidor de Actions](../tests/runtime/course-action-server.test.js) conferem o catálogo e as operações. Os [testes de execução de tarefas](../tests/runtime/course-human-task-executor.test.js) e os [testes do MCP](../tests/runtime/course-human-mcp.test.js) verificam referências, autorização, continuação e recuperação de respostas incertas. Esses testes usam dados controlados; a [verificação local dos canais](prova-local-canais-autoria.md) exercita o serviço completo.
