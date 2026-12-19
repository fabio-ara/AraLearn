# Processo por tarefa e configuração do curso

A criação de um curso usa decisões de desenho e um processo de trabalho. Esses dois conjuntos têm origens e alcances próprios. O AraLearn não guarda perfis de autoria reutilizáveis nem parâmetros manuais pessoais na conta: cada tarefa recebe o processo e o mandato correntes do trabalho, enquanto as escolhas de configuração ficam ligadas ao curso e aos objetos que orientam.

| Registro | Pergunta que permite responder | Onde vive |
| --- | --- | --- |
| Configuração do curso | Quais decisões de desenho se aplicam agora a este curso ou recorte? | Curso e escopos curriculares |
| Processo da tarefa, ou mandato | Como esta tarefa pode conduzir o trabalho autorizado? | Referência calculada e enviada em cada tarefa |
| Configuração aplicada | Quais decisões orientaram a produção desta unidade? | Registro da unidade produzida |
| Base explicativa aplicada | Qual versão da explicação e de suas fontes foi usada nessa produção? | Registro da unidade produzida |

O [capítulo de autoria contextual](autoria-contextual.md) relaciona esses registros às tarefas de MCP e Actions. Uma mudança na configuração do curso orienta trabalhos seguintes; o conteúdo já salvo conserva sua configuração aplicada até ser produzido novamente.

## Dimensões independentes

Uma pessoa pode preferir um trabalho mais curto na conversa e, ao mesmo tempo, pedir uma explicação extensa para o estudante. A concisão da conversa pertence à tarefa corrente; a extensão do conteúdo pertence ao desenho do curso e da unidade. Um pedido de correção pontual não reescreve automaticamente todas as unidades do curso.

Não há tela de preferências pessoais de autoria. O processo de uma tarefa é expresso pelo próprio pedido e pelo mandato vigente: o assistente consulta o estado do curso, a autorização dada pela pessoa e as condições atuais antes de agir. A configuração de desenho é consultada com `consultar_configuracao` e ajustada por tarefas como `ajustar_configuracao`, `ajustar_orientacao` e `ajustar_componentes`.

## Persistência e fronteira de acesso

A configuração pedagógica pertence ao curso e admite valores em escopos curriculares. O histórico de decisões e a configuração aplicada às unidades permanecem vinculados ao curso. O processo de uma tarefa não é uma preferência da conta: ele é derivado a partir da conta, do curso e das condições correntes e devolvido como referência para a continuação.

As antigas tabelas de perfis e preferências de processo da conta foram retiradas do esquema corrente. Não existe operação corrente para listar, salvar, aplicar ou excluir perfis pessoais de autoria. Aparência e sincronização pertencem às [configurações do dispositivo](configuracoes.md); identidade pública e foto pertencem à [conta](uso-do-app.md#alterar-perfil-e-aparência).

Cada gravação informa a revisão do curso que a pessoa estava editando. Uma tentativa recebe uma identidade de pedido, `requestId`, para recuperar o resultado quando a resposta se perde: repetir a mesma identidade e o mesmo conteúdo devolve o recibo correspondente; reutilizar a identidade com outro conteúdo é conflito.

## Resolução com curso e mandato

O mandato corrente é identificado por uma referência `mandato-v2:` calculada a partir da conta, do curso e das condições de desenho vigentes. A referência não concede autorização nem aprova o mapa: apenas vincula a continuação às condições que foram relidas. Se o curso ou suas condições mudarem, uma referência antiga é recusada até nova leitura.

As tarefas `retomar_curso`, `preparar_materializacao`, `salvar_parte` e `materializar_parte` aceitam o campo `processo` com essa referência. A alternativa é `autonomo: true`, pedida expressamente para aquele curso quando se deseja produzir sem esperar a aprovação curricular; nesse caso, o mapa permanece em rascunho e a autorização humana continua registrada como ausente. Os dois campos não podem ser combinados na mesma chamada.

O acordo entre `processo` e `autonomo` atende ao pedido corrente. A autorização de acesso, a aprovação do mapa e a declaração de revisão humana são verificadas separadamente. Uma tarefa não transforma continuidade em aprovação nem aprovação em revisão.

Na conversa conectada, o assistente deve primeiro reler o curso quando houver mudança nas condições, usar a referência devolvida pela leitura atual e conferir o resultado salvo antes de seguir. O [fluxo de retomada](fluxos-prompts-e-contratos.md#conservar-o-acordo-durante-a-retomada) detalha esse percurso.

## Calibração da configuração aplicada

A **calibração** explicita os valores escolhidos para parâmetros automáticos e os motivos da escolha diante do conteúdo. Se uma unidade precisa desenvolver uma relação nova, o assistente escolhe as formas explicativas pertinentes e registra essa decisão. Valores fixados para o curso ou para um recorte e condições de pesquisa são preservados pelo servidor.

Mudar a intenção orienta a próxima produção. Para relacioná-la às unidades existentes, `aplicar_configuracao_instrucional` registra expressamente a configuração aplicável ao recorte inspecionado. A operação preserva o texto e a base explicativa aplicada; uma diferença material de desenho pode desatualizar a declaração anterior de revisão.

A configuração admite escolhas no escopo do curso, da lição, da microssequência ou da unidade, conforme o parâmetro. O catálogo único define os valores aceitos, os locais de aplicação e os rótulos usados pela interface, pelos canais e pelo banco. Valores, motivos e origens são validados em conjunto antes de salvar; uma escolha incompatível desfaz o lote inteiro.

## Base explicativa aplicada às unidades

A explicação pode mudar depois da produção de uma unidade. Para distinguir a base usada naquela produção da base disponível hoje, cada unidade pode guardar um registro de **base explicativa aplicada**. Esse registro identifica a microssequência, sua versão e uma impressão digital, ou *hash*, dos dados relevantes da base: o conteúdo, suas relações curriculares, suas fontes e os arquivos vinculados.

O contrato `aralearn.applied-explanation-basis.v1` usa `microsequenceId` para identificar a microssequência, `entityVersion` para sua versão e `basisHash` para essa impressão digital. Quando o registro está ausente, o sistema conserva a ausência em vez de deduzir uma aplicação a partir da explicação atual.

A gravação das unidades captura a base após salvar a explicação e suas fontes, na mesma transação: todas essas mudanças se confirmam ou são desfeitas juntas. A base precisa estar completa e a unidade precisa pertencer à microssequência indicada. Recuperar o recibo da tentativa conserva o resultado já salvo.

| Ação posterior | Efeito sobre a base aplicada |
| --- | --- |
| Editar diretamente a unidade no Estudo | Conserva o registro da produção anterior. |
| Editar a explicação ou suas fontes no Estudo ou por tarefa | Conserva a base aplicada às unidades existentes e permite distinguir o estado anterior do atual. |
| Produzir expressamente as unidades de novo | Substitui o registro pela base salva que rege a nova produção. |
| Copiar o curso com autorização | Conserva a base aplicada e identifica o curso de origem. |
| Exportar a autoria | Transporta a proveniência separadamente do conteúdo importável. |

A base aplicada participa da identificação do conteúdo inspecionado na revisão autoral. Reaplicar uma base diferente pode desatualizar essa revisão, mesmo quando o texto da unidade permanece igual. A [revisão por objeto](explicacao-e-revisao-humana.md) relaciona essas mudanças à nova inspeção humana.

## Realização da configuração na inspeção

Uma escolha aplicada precisa ser comparada com o material que ela orientou. Se a configuração pede contraste, por exemplo, a inspeção localiza os casos e a diferença que o texto permite compreender. Se pede variação, reúne as práticas do mesmo requisito na microssequência e examina o que muda entre elas. Esse trabalho forma a dimensão **realização da configuração**, `configuration`, do parecer de IA.

A leitura focal dos canais oferece os valores, motivos e origens aplicados, junto das definições do catálogo. O parecer usa como evidência trechos e valores presentes na base salva. Um parâmetro histórico desconhecido conserva seu nome e a ausência de definição.

A inspeção distingue uma escolha automática contextual de uma condição fixada. A primeira pode ser calibrada com justificativa após examinar o conteúdo; a segunda exige preservar a decisão de quem a fixou. Quando a realização está insuficiente ou carece de evidência relevante, o parecer registra `insufficient` e indica se cabe corrigir o material, reconciliar a declaração ou calibrar a escolha automática. `not_applicable` corresponde à ausência de parâmetro pedagógico observável aplicável àquele alvo.

O percurso aceita uma confirmação expressa ou um achado por problema no confronto. A inspeção avulsa usa o formato completo. Ambos registram seis dimensões, conforme o [ciclo de inspeção por IA](auditoria-de-conformidade-instrucional.md#inspeção-por-ia-sobre-o-conteúdo-salvo). Pareceres históricos com cinco dimensões ou sem esse detalhamento conservam a base e o julgamento originais.

## Como verificar o processo, a configuração e a base aplicada

Os testes do [servidor de Actions](../tests/runtime/course-action-server.test.js) conferem as 49 tarefas, as 28 operações e a rejeição das antigas tarefas de perfis e preferências pessoais. Os [testes de desenho](../tests/runtime/course-human-design-tasks.test.js) e os [testes de parâmetros de desenho](../tests/runtime/course-design-parameters.test.js) examinam o catálogo, os escopos e as tarefas de configuração.

Os [testes do contrato de base aplicada](../tests/runtime/applied-explanation-basis.test.js) verificam formato, ausência de registro e origem na exportação. Os [testes de gravação](../tests/runtime/applied-explanation-basis-pglite.test.js) exercitam captura, preservação em edições, reaplicação, cópias sucessivas e reversão de operações inválidas. A [prova dos canais](prova-local-canais-autoria.md) examina separadamente os clientes com o serviço local completo.
