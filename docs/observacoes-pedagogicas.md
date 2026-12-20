# Observações e anotações ancoradas

Uma dúvida ou sugestão precisa conservar o ponto do curso que a motivou. No AraLearn, cada observação fica ligada a um objeto identificável, como uma explicação, uma unidade ou uma fonte. Essa ligação permite voltar ao conteúdo para compreender o apontamento. No modelo de dados, o registro recebe o nome **anotação ancorada**; na interface, ele aparece em **Observações**.

O proprietário examina a questão, responde e, quando necessário, propõe uma correção. Registrar o apontamento conserva o conteúdo como estava. Alterá-lo exige uma decisão de autoria, seguida da gravação e da conferência do resultado, conforme o [ciclo de revisão e correção](auditoria-de-conformidade-instrucional.md).

## O que o registro contém

Cada observação conserva texto, categoria e **alvos**, os objetos aos quais ela se aplica. Os caminhos curriculares permitem localizar esses objetos no curso. A identificação de quem contribuiu, a origem do apontamento e sua data documentam a **proveniência** do registro. Sua versão e seu estado permitem acompanhar o tratamento da questão, e a resposta do proprietário permanece associada à mesma observação.

Editar o registro conserva sua identidade e cria uma nova versão. Uma alteração no texto pode mudar a questão a examinar; por isso, a decisão posterior precisa corresponder à versão apresentada à pessoa.

O [contrato das observações](aralearn-contract.md#observações-e-revisão) admite os alvos abaixo, conforme a operação e a interface disponíveis.

| Grupo de alvos | Objetos previstos |
| --- | --- |
| Organização curricular | Curso, módulo, lição, tópico e microssequência. |
| Conteúdo | Explicação e unidade de estudo. |
| Materiais de referência | Fonte e âncora de fonte. |

A âncora de fonte localiza um trecho do material consultado. Ela é diferente da ligação entre a observação e seu alvo. [Fontes, citações e referências](fontes-e-citacoes.md) desenvolve essa distinção.

## Categorias

As categorias permitem agrupar e filtrar observações durante a triagem. **Dúvida**, **Possível erro**, **Trecho confuso**, **Sugestão** e **Pedido de reformulação** descrevem a interpretação de quem registrou o apontamento. **Sem categoria** permite escrever sem classificá-lo.

A categoria pode ser corrigida depois, conservando o texto e o alvo. Um apontamento classificado como **Possível erro**, por exemplo, orienta a conferência do conteúdo e das fontes. A decisão sobre o que corrigir depende dessa leitura. O texto e seus alvos permitem tratar a questão mesmo quando a classificação ficou em aberto.

## Registrar durante o Estudo

Entre numa conta com acesso ao curso. Na unidade, abra **Observações**, escreva o apontamento e use **Enviar observação**. Podem existir várias entradas suas no mesmo alvo. O campo aceita até 2.000 caracteres e informa o espaço disponível.

O rascunho permanece no dispositivo até a confirmação. Se a conexão cair, a fila própria de observações conserva o envio, separadamente do progresso. O [guia do estudante](guia-estudante.md#escolher-quando-sincronizar) explica a sincronização automática e manual.

O texto fica disponível para quem escreveu e para o proprietário, que recebe as contribuições na caixa de entrada do curso. Cada estudante consulta seus próprios registros. Visitantes podem estudar cursos públicos; para enviar observações, precisam entrar numa conta.

Retirar uma observação remove-a da consulta corrente, conforme as regras de [retenção e privacidade](privacidade.md). Se a questão continuar relevante depois de uma mudança no alvo, registre-a sobre o conteúdo atual.

## Registrar pelo assistente conectado

A pessoa proprietária pode manter uma observação autoral pelo assistente conectado, usando `registrar_observacao` e `editar_observacao`. A tarefa aceita a explicação, uma unidade ou um conjunto de alvos quando o mesmo apontamento se aplica a esses objetos. A referência devolvida identifica a entrada e suas incidências; o texto não altera o conteúdo do curso.

Os canais [MCP](autoria-mcp.md) e [Actions/OpenAPI](autoria-actions.md) consultam a fila por `consultar_observacoes` e recuperam a base anterior com `preparar_revisao`. A pessoa também pode abrir a unidade no Estudo, examinar os vínculos e as fontes e editar diretamente os campos permitidos antes de pedir uma nova leitura.

A seleção cria **uma única observação com vários alvos**. A central conta essa entrada uma vez, mesmo quando ela aparece em mais de um objeto. Cada alvo conserva sua própria pendência: a decisão sobre uma unidade se aplica àquela unidade, enquanto os demais alvos aguardam decisão. Incluir ou retirar um alvo muda o alcance do apontamento e conserva o conteúdo vigente, inclusive edições já salvas.

Escolha o alvo pelo lugar em que o problema precisa ser tratado. Um apontamento sobre a base pertence à explicação; um problema restrito ao enunciado ou ao retorno de uma prática pertence à unidade. A mesma questão pode abranger ambos. Essa escolha identifica quais objetos precisarão ser relidos antes da correção e quais resultados serão conferidos depois.

## Caixa de Observações

As tarefas do assistente conectado permitem filtrar registros, abrir seus detalhes, consultar os alvos e comparar a base anterior com o conteúdo vigente. A consulta mostra o total de observações autorais pendentes do curso e o recorte selecionado. O papel da pessoa, a permissão e o estado do registro determinam as ações disponíveis. Os links `#/estudo/...` retornam ao objeto enquanto ele estiver acessível.

Nas observações autorais, **aprovar** aceita o resultado apresentado nos alvos selecionados. **Encerrar sem alteração** registra que a pessoa considera aquela pendência encerrada sem outra mudança, por exemplo porque decidiu manter o conteúdo vigente. A decisão pode abranger parte dos alvos, observações selecionadas ou todas as pendências do recorte apresentado. Se uma observação mudar depois da leitura, será necessária nova conferência.

A gravação de uma correção e a decisão sobre seus alvos são etapas distintas. O salvamento conserva o resultado que será examinado. A aprovação ou o encerramento expressos resolvem as pendências correspondentes.

### Estados da triagem

As contribuições de estudantes e os registros anteriores utilizam os estados abaixo. Nas novas observações autorais, a decisão é acompanhada também em cada alvo, como descrito na seção anterior.

| Estado | Significado |
| --- | --- |
| Aberta | O apontamento permanece pendente de consideração. |
| Considerada | O proprietário registrou que considerou a contribuição. |
| Resolvida | A triagem foi encerrada. |
| Retirada | A contribuição saiu da consulta corrente. |

O encerramento pode decorrer de uma resposta à dúvida, de uma correção conferida ou da decisão de manter o conteúdo. Para saber como a questão foi tratada, consulte a resposta e as decisões registradas, além do estado.

## Da observação à revisão

O assistente conectado relê as observações pertinentes, o alvo e o contexto necessário antes de propor mudanças. Unidades próximas podem ajudar a examinar a progressão, os conhecimentos oferecidos ao estudante e as fontes utilizadas. A proposta distingue os objetos consultados para compreender o problema daqueles que serão alterados.

Depois da autorização, a correção é aplicada e o resultado salvo é relido. A observação continua pendente até a pessoa aprovar os alvos apresentados ou encerrá-los expressamente. A comparação conserva a base anterior necessária a essa decisão. Se o texto da entrada mudar durante a preparação da correção, a nova versão precisa ser considerada. Conflitos e alvos ainda sem decisão permanecem na fila.

Quando há exigência de inspeção por IA, a aprovação aguarda um parecer atual, com as seis dimensões avaliadas e conclusão consistente. A pessoa pode continuar salvando e trabalhando no material enquanto trata a pendência, ou encerrar expressamente uma observação que deixou de exigir mudança. A [inspeção por IA](aralearn-contract.md#inspeção-por-ia) explica a relação entre a base examinada, os critérios e a conclusão.

A decisão sobre uma observação registra o tratamento daquele apontamento. A [revisão autoral](explicacao-e-revisao-humana.md#revisão-independente-por-objeto) tem outro alcance: declara que a pessoa inspecionou a explicação ou unidade salva. Cada ação conserva seu próprio registro.

### Operações nos canais conectados

As integrações [MCP](autoria-mcp.md) e [Actions/OpenAPI](autoria-actions.md) oferecem as mesmas operações de revisão. As referências retornadas pelo serviço identificam os objetos e as versões apresentados para a decisão.

| Operação | Função |
| --- | --- |
| `preparar_revisao` | Obter o contexto e, com a referência devolvida pela fila, recuperar a comparação literal de um alvo. |
| `aplicar_correcoes` | Gravar a alteração autorizada. |
| `retomar_correcao` | Recuperar uma tentativa cujo resultado ficou incerto, conferindo conteúdo e fila sem reaplicar a correção. |
| `editar_observacao` | Alterar o texto da entrada, conservando sua pendência. |
| `registrar_inspecao` | Salvar o parecer sobre a base examinada, conforme o contrato de inspeção. |
| `decidir_observacao` | Registrar a decisão expressa da pessoa sobre as versões apresentadas. |

Quando a aprovação depende de inspeção por IA, o contrato exige parecer atual, seis dimensões completas e conclusão `consistent`. Uma resposta perdida depois da gravação exige recuperar o resultado da tentativa original antes de iniciar outra alteração.

## Relação com fontes

Uma observação pode contestar uma obra ou uma localização específica. A revisão consulta a referência, o papel atribuído à fonte e o trecho pertinente. Conforme o problema, a correção pode ajustar metadados, a localização ou o vínculo com o conteúdo.

O apontamento motiva a conferência. A sustentação factual da explicação continua dependendo do material consultado e de sua relação com a afirmação didática. Essa distinção permite tratar uma dúvida sobre a referência sem atribuir ao comentário o papel de fonte bibliográfica.

## Privacidade e minimização

Registre somente o necessário para compreender o problema. Proteja a privacidade de terceiros e limite os trechos de obras à finalidade da contribuição e aos direitos de uso. O acesso e a retenção seguem a [política de privacidade](privacidade.md).

A observação guarda o apontamento destinado ao curso. Na revisão conversacional, o conector fornece o recorte autorizado necessário ao trabalho. O resumo da conversa pode encaminhar ao conteúdo salvo, conservando o material completo no aplicativo.

Após a decisão do último alvo, o texto operacional dispensável é removido. Metadados mínimos permanecem por 14 dias para conferir a decisão e recuperar respostas perdidas. Bases e arquivos compartilhados permanecem enquanto forem necessários a outra pendência ou ao conteúdo vigente. Assim, um documento ainda usado por outro objeto continua disponível conforme suas permissões. Observações antigas sem uma cópia anterior verdadeira informam essa ausência.

<a id="analytics-e-pesquisa"></a>

## Dados de autoria e pesquisa

As tarefas `exportar_autoria` e `comparar_cursos` apresentam contagens de observações criadas, abertas e resolvidas no escopo, quando esses estados são atribuíveis. Não há painel de dados de autoria na interface principal. Elas descrevem as contribuições e sua triagem. Interpretar a qualidade do material, a participação ou a aprendizagem exige dados e critérios próprios.

Uma frequência maior de observações pode refletir mais problemas, maior disposição para contribuir ou uma tarefa diferente. A ausência de apontamentos também admite explicações distintas. Uma investigação precisa definir protocolo, consentimento, minimização e regras de interpretação adequados à pergunta. Consulte [Dados de autoria](analytics-instrucionais.md) e o [guia de investigação](guia-pesquisador.md).

A revisão de [Shute (2008)](referencias.md#ref-shute2008feedback) discute retorno claro e específico dirigido ao estudante. No AraLearn, essa relação ajuda a formular perguntas sobre a utilidade das observações para melhorar o material. Avaliar as categorias adotadas pelo produto exige um estudo próprio, que compare resultados e esforço com os do registro de texto livre.

<!-- referências locais: início -->

## Referências

- [Shute (2008)](referencias.md#ref-shute2008feedback): Valerie J. Shute (2008). **Focus on Formative Feedback.** *Review of Educational Research*, 78(1), p. 153–189.

<!-- referências locais: fim -->
