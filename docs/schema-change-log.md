# Alterações do esquema de dados

O AraLearn guarda no PostgreSQL o conteúdo compartilhado e as relações que o
mantêm coerente. A organização dessas tabelas, funções e regras de acesso é
chamada de **esquema de dados**. Cada *migration* é um arquivo SQL versionado que
leva esse esquema de um estado conhecido ao seguinte, preservando ou
transformando os dados conforme a mudança exige. A
[persistência relacional](persistencia-relacional.md) apresenta primeiro o
funcionamento corrente; este registro conserva a sequência histórica das
alterações.

O título de cada entrada começa pelo identificador temporal da migração; esse
identificador informa a ordem exata das alterações. O **manifesto da execução**
declara qual revisão do esquema o site e as funções remotas esperam encontrar. Testes
locais verificam regras e transformações com dados controlados; a implantação
hospedada acrescenta a conferência do ambiente que realmente atende ao
aplicativo. Os verbos no presente descrevem o efeito de cada mudança naquela
etapa; contratos posteriores podem substituí-lo. A sequência executável completa
está em [migrações](../supabase/migrations/), e o [relatório de encerramento da
v10](revisao-v10-estudo-implementacao.md) situa a publicação da versão 0.0.100.
Outros termos recorrentes estão no
[glossário técnico](glossario-tecnico.md).

## 20261224000100 — vínculos de prática durante a revisão

Quando uma edição invalida a aplicação pedagógica de uma unidade, a inspeção da unidade conserva os identificadores dos requisitos que a prática atendia. A próxima edição pode assim preservar os recursos necessários antes da resposta. A reaplicação explícita substitui essa pendência. Ao copiar o curso, os vínculos pendentes passam a apontar para os requisitos correspondentes no novo plano. A migração não reconstitui vínculos perdidos anteriormente e mantém as permissões de leitura.

## 20261223231621 — requisitos de evidência no planejamento e no repertório

A leitura do plano e a consulta de repertório voltam a entregar a descrição gravada em cada requisito. É nesse campo que o autor registra quais componentes usar na Explicação e nas unidades. A produção e a assistência de estudo podem conferir essas escolhas ao retomar a microssequência. A migração altera as duas funções de leitura e a revisão do manifesto. Conserva textos livres, cursos, progresso e permissões.

## 20261220225000 — seleção de fontes na substituição de unidades

A materialização encaminha a seleção explícita de fontes ao mesmo escritor que aplica as correções. Isso permite retirar o vínculo antigo e ancorar a passagem na nova unidade na mesma transação. Sem o sinal de substituição, a função conserva os vínculos omitidos. A atualização altera a função e o manifesto sem regravar conteúdos, permissões ou progresso.

## 20261220120100 — retirada da integração de autoria por Actions

A integração de autoria externa passa a usar somente o OAuth do MCP. A migração
retira as funções públicas exclusivas do OAuth de Actions e remove as tabelas de
clientes, autorizações e tokens desse canal, sem `CASCADE`: uma dependência
inesperada interrompe a transação. O controle de reenvios de criação deixa de
consultar tokens de Actions, as origens `actions` saem da aplicação de
configuração de desenho e o inventário de resíduos deixa de classificar
`legacyOAuth`. O manifesto do runtime avança para `20261220120100` e perde a
capacidade `gpt-actions-openapi-v1`. Permanecem as funções remotas
`aralearn-course-api` e `aralearn-authoring-mcp`. O histórico do curso e a
geração que bloqueia reenvios não são reescritos.

## 20261220120000 — evidências da inspeção pedagógica

A suficiência da Explicação exige uma passagem do capítulo. Quando há prática, a tarefa e o comentário precisam de trechos da mesma atividade, separados conforme o momento em que aparecem. O percurso só aceita como conhecimento prévio uma passagem do repertório declarado no mapa. A mudança reavalia a validade das inspeções e das leituras sem reescrever cursos, recibos ou decisões humanas. A função de registro conserva as verificações de permissão, revisão e repetição de pedidos.

## 20261220014751 — histórico pessoal de estudo

A exclusão de um curso público preserva para cada outro estudante a posição em cada lição e os nomes das unidades concluídas. O servidor verifica a correspondência entre as unidades e as lições, a permissão de leitura e a revisão informada antes de retirar arquivos. Se não puder conservar o significado do progresso ou se houver marcas de revisão de outro estudante, a operação para. O histórico só fica disponível para o próprio estudante na primeira página da lista de cursos, sem busca. A retomada após a remoção física confere a revisão resultante da preparação.

## 20261219000300 — geração de pedidos de criação e cópia

A criação e a cópia usam a mesma autorização de sessão e a geração vinculada à intenção original. A reabertura de uma conta protegida exige uma nova sessão. A instalação não suspende nenhuma conta.

## 20261219000200 — retirada das preferências de autoria

As funções e tabelas que guardavam preferências manuais foram retiradas. A migração para quando ainda há registros nessas tabelas para impedir um descarte coletivo.

## 20261219000100 — evidência de inspeção

Cada parecer precisa fundamentar suas conclusões no texto apresentado no alvo correspondente. Uma mudança de base invalida o parecer dependente.

## 20261217000100 — reutilização das bases de inspeção

O banco mantém em `private.course_learner_pass_basis_cache` uma geração de
resumos criptográficos por curso. A chave inclui o conteúdo e a ordem das
unidades, o público, os vínculos de planejamento, as escolhas, as fontes
e os anexos que podem afetar uma base. Se essas entradas mudarem, descarte
o mapa anterior ao calcular as bases. Mudanças nas funções que formam uma
base exigem revisar os campos da chave e atualizar a versão dela.

A chamada `get_course_learner_pass_for_actor_v2` verifica o acesso em cada
lote, calcula até 16 bases ausentes e informa quantas faltam. O último lote
devolve o percurso. Cada consulta recompõe a ordem, as dependências, as
leituras e os pareceres vigentes. A versão anterior da chamada continua
disponível e calcula as bases que faltarem na mesma consulta. A migração
preserva os registros originais e o progresso de estudo.

## 20261216000100 — segunda leitura do conteúdo salvo

Cada leitura em `private.course_learner_passes` pertence ao curso e ao autor
autorizado. Ela aponta para uma versão da sequência de estudo e, quando
necessário, para a unidade que fornece uma premissa ou retoma uma sondagem.
A referência ao parecer conserva a data e a impressão digital do relatório.
As operações de serviço recalculam a cobertura a partir das entidades e da
materialização das partes. A escrita confere o acesso, bloqueia o curso e
confere a versão antes de associar o parecer à leitura.

O [percurso de revisão](autoria-mcp.md#revisão-incluída-na-criação) aproveita
as bases da inspeção por IA. Não há atualização em massa de cursos antigos.
O aplicativo anterior pode continuar usando os dados de estudo sem consultar
a tabela nova.

## 20261020090110 — preparação em lotes limitados

O salvamento transfere até 128 trechos por requisição e reserva o tamanho integral antes do primeiro lote. Leituras parciais permanecem inacessíveis até a conferência final do hash UTF-8. A mesma reserva contabiliza lotes interrompidos nos limites por conta e globais; expiração e exclusão em cascata removem seus trechos. Repetir um lote idêntico não duplica dados; sobreposições, lacunas e mudanças de metadados são recusadas. O método do adapter mantém seu contrato e prazo total, e a RPC que recebia o corpo inteiro foi retirada.

## 20261020081444 — menos materialização ao salvar leituras

A validação percorre os trechos na ordem do array, calcula seus offsets UTF-16 uma vez e conserva as posições para a gravação. Isso remove a expansão materializada de JSON, a ordenação do agregado e a janela cumulativa do caminho de salvamento. O hash continua sendo calculado sobre o literal UTF-8 completo; tipos, limites, permissões, invalidação e retenção permanecem verificados. Não há alteração de conteúdo ou da interface.

## 20261020045119 — contagem eficiente de offsets UTF-16

A gravação da leitura preparada valida o total de unidades UTF-16 e calcula os
offsets cumulativos dos trechos com a mesma regra. A função SQL conta diretamente
os caracteres suplementares, evitando a substituição regex aplicada a cada
string; offsets, literalidade Unicode, limites dos trechos e demais validações
permanecem iguais.

## 20261020005726 — continuações de leitura entre instâncias

Exportação e revisão guardam temporariamente a página literal preparada no PostgreSQL. Cada continuação lê somente dois trechos adjacentes, mesmo quando outra instância da função remota atende ao pedido. A identidade opaca liga ator, consulta, revisão, página e hash; a função confirma a permissão atual, a versão das observações e a geração dos dados e a seleção textual pelos títulos próprios antes de devolver qualquer trecho. Triggers invalidam a preparação quando mudam conteúdo, planejamento, parâmetros, fontes, mídia ou observações, inclusive sem avanço da revisão do curso.

O armazenamento é privado, inacessível diretamente aos papéis de cliente, limitado a quatro leituras por ator, dezesseis no total e 96 MiB de texto UTF-8 vivo. Cada leitura expira em uma hora. A limpeza executa a cada quinze minutos e ao preparar outra leitura; excluir o curso ou a conta remove os trechos por cascade. Esses limites descrevem texto vivo, não o tamanho físico do banco com índices, compressão e versões mortas. A continuação expirada ou invalidada pede reiniciar a consulta e não remonta o curso silenciosamente.

Os offsets continuam em unidades UTF-16 e os fragmentos preservam pares substitutos, JSON literal, bases de inspeção, links e decisões. Uma nova página lógica recebe outra preparação. Referências formais mantêm a validação corrente de acesso e hash da base; armazenar o texto não certifica leitura nem qualidade pedagógica. Não há mudança da interface nem do conteúdo dos cursos. Alterações futuras incompatíveis na projeção devem avançar a versão de representação em coursePreparedHumanRead.js.

## 20261019232352 — resolução de parâmetros por escopo

A leitura dos parâmetros pedagógicos restringe as atribuições consultadas aos escopos do caminho curricular e reaproveita a expansão do snapshot durante a mesma resolução. Um índice por curso, tipo e referência de escopo evita percorrer todas as atribuições do curso para cada unidade durante análises e exportações extensas.

A migração preserva valores, motivos, precedência das condições de pesquisa, exceções autorais, herança e permissões. Não reescreve conteúdo nem configurações e mantém os contratos públicos. A redução de trabalho no banco não reduz o conteúdo do artefato exportado.

## 20261018233443 — leitura do mapa curricular em cursos extensos

A [migração](../supabase/migrations/20261018233443_curricular_map_lean_version_read.sql)
consulta a revisão do curso e a versão do plano diretamente nas linhas de origem,
sem materializar o plano completo para obter esses dois valores. O mapa permanece
integral, com a mesma base de aprovação, hash, permissões e estabilidade da leitura.
O limite da leitura legada continua vigente; ultrapassá-lo no conteúdo explicativo
não impede consultar o mapa curricular. O manifesto acompanha a nova revisão do
esquema, sem acrescentar capacidades ou transformar dados de curso.

## 20261018160627 — triagem compacta de inspeção por IA

A [migração](../supabase/migrations/20261018160627_course_inspection_triage.sql)
adiciona páginas de estado de inspeção com identificadores posicionais executáveis
na leitura formal. O cursor da página é separado do ordinal global das unidades;
explicações usam módulo, lição e posição da microssequência. A RPC recalcula o
estado pela base corrente e retorna somente currentness, dimensões, resultado
resumido e metadados focais, sem conteúdo, fontes ou base pedagógica. A leitura
de curso inteiro não materializa o índice estrutural. A RPC exige owner, papel de
serviço e revisão esperada; cursor ordinal é limitado ao recorte e cada página
refaz a avaliação corrente. `preparar_revisao(resumo:true)` não substitui
`auditoria:true`. A prova PGlite cobre o SQL real e estados após alterações locais;
não é prova hospedada nem de latência do serviço.

## 20261018062036 — captura de base apenas na produção

A [migração](../supabase/migrations/20261018062036_capture_basis_only_for_produced_units.sql)
condiciona o hook de captura à presença de unidades efetivamente produzidas.
O fechamento vazio preserva as bases existentes; o guard direto de 1..64 unidades,
os controles de acesso, CAS, locks e recibos permanecem intactos.

## 20261018031500 — recibo da conclusão sem regravar conteúdo

A [migração](../supabase/migrations/20261018031500_complete_saved_part_receipt.sql)
separa o fechamento técnico da composição de conteúdo. Depois das verificações
existentes de propriedade, serviço, revisão e bloqueios, o núcleo cria o recibo
atômico para o lote vazio autorizado. O wrapper conserva a validação integral do
acumulado, registra a conclusão e avança a revisão somente quando há mudança.
A composição genérica continua recusando listas vazias. Unidades, explicações,
configuração, fontes e pareceres existentes não são regravados; repetição da mesma
requisição devolve o recibo e conflitos de revisão ou identidade continuam recusados.

## 20261017193000 — conclusão de parte já acumulada

A [migração](../supabase/migrations/20261017193000_complete_saved_course_authoring_part.sql)
permite que o RPC de materialização receba `p_units: []` somente quando
`p_complete=true`. O helper incremental continua montando o conjunto acumulado
sob lock e valida pedagogia, dependências, aplicações e cobertura; o núcleo não
repassa unidades para composição. A conclusão atualiza apenas o estado técnico
da parte, sem regravar corpos, posições, fontes, aplicações, configuração ou
inspeções existentes.

O manifesto avança para `20261017193000` sem alterar as capacidades já
declaradas. O catálogo humano avança para `11.6.0`, pois `preparar_materializacao`
e `materializar_parte` passam a publicar a mesma forma de conclusão sobre o
acumulado. O preparo permanece somente-leitura e devolve `ready` ou `blocked`
segundo o conteúdo salvo. A prova local distingue revisão humana de parecer de
IA e confirma que ambos os readers preservam a atualidade depois da conclusão;
uma alteração do corpo torna o parecer de IA pendente e a revisão humana
obsoleta. RLS e permissões efetivas no ambiente hospedado continuam sujeitas à
verificação de implantação.

## 20261017181734 — projeção lean do plano de revisão

A [migração](../supabase/migrations/20261017181734_review_plan_lean_projection.sql)
substitui somente `public.get_owned_course_review_plan_for_actor_v1` por uma
projeção explícita para `preparar_revisao`, sob o contrato interno
`aralearn.course-review-plan.v1` e o transporte
`curriculum-backed-review-lean-v1`. A leitura conserva currículo, títulos,
posições, objetivos, Explicações, dependências, pré-requisitos, escopo,
cobertura, fontes previstas e partes/progressão. Ela omite proveniência das
unidades de análise, progresso por parte, contagens, `studyUnitCount` e
`approvalBasis`; a aprovação do mapa continua pertencendo ao leitor integral.
O plano v5 e os demais consumidores permanecem inalterados. O acesso continua
restrito ao owner autorizado e ao modo de serviço, a revisão do curso é
conferida antes do uso e o digest cobre os campos apresentados. O manifesto
avança para `20261017181734`, mantendo as capacidades declaradas; o catálogo
humano não muda. A prova local usa gates de ACL simulados; RLS e permissões
efetivas no ambiente hospedado permanecem sujeitas à verificação de implantação.

## 20261017140000 — leitura estrutural do plano para revisão

A [migração](../supabase/migrations/20261017140000_review_plan_focal_read.sql)
parametriza o construtor privado do plano para omitir somente as avaliações
globais de `contentReview` na leitura que prepara uma revisão formal. A nova
`public.get_owned_course_review_plan_for_actor_v1`, restrita a `service_role` e
ao mesmo guard de titularidade, conserva curso, currículo, explicações,
dependências, mapa, cobertura, lotes e o hash de aprovação do mapa. O estado de
revisão por alvo continua vindo de `readReviewContext`; a v5 não muda e segue
entregando a árvore com revisões para seus demais consumidores. Os digests de
reuso continuam cobrindo a explicação focal, as dependências e a página. O
manifesto avança para `20261017140000` e declara
`course-review-plan-projection-v1`; o catálogo humano permanece em `11.5.0`.

## 20261017130000 — lote atômico de comandos de desenho

A [migração](../supabase/migrations/20261017130000_atomic_design_command_batch.sql)
executa os comandos de `ajustar_configuracao` em uma única transação e publica
somente um recibo externo do lote. Cada subcomando usa o writer simples já
existente; quando altera o desenho, a revisão real do curso avança uma vez. O
resultado conserva a última revisão efetiva da cadeia CAS, e qualquer falha
intermediária reverte todos os efeitos, inclusive os avanços de revisão e os
recibos internos. O lote aceita até 13 comandos e 32 KiB, mantendo o orçamento
vigente. O leitor de recuperação aceita apenas o lote novo e o comando
`apply_course_design_command_v3` já emitido; o ramo legado devolve somente o
`change` salvo e nunca o converte em lote. O manifesto avança para
`20261017130000`, declara `contextual-design-command-atomic-batch-v1` e o
catálogo humano avança para `11.5.0`.

## 20261017120000 — orçamento do comando instrucional

A [migração](../supabase/migrations/20261017120000_instructional_command_budget.sql)
substitui o teto herdado de 32 KiB dos dois comandos que carregam lote de
unidades (`set_study_unit_applications` e `apply_study_unit_configuration`) por
um contrato nomeado de 256 KiB, medido em octetos do próprio jsonb recebido. O
número reusa a referência numérica que a leitura do mesmo desenho já aplica
(`get_owned_course_design_for_actor_v3`, 262144 octetos); leitura e comando não
são o mesmo payload. No lote observado de sete unidades, o comando real mede
33279 octetos e ficava acima do teto herdado. A recusa por tamanho passa a
devolver 413 `course_command_too_large` no lugar do 422 genérico, a validação
estrutural de superfície continua antes do orçamento e a validação de cada
unidade permanece no laço. O lote é atômico: exceder o orçamento não grava
parte das unidades nem cria recibo. Os comandos de plano e vínculo e os
delegados ao núcleo de preferências mantêm os tetos que já tinham, e nenhuma
capacidade nova é declarada: o manifesto avança para `20261017120000`.

## 20261016171317 — capacidade de âncoras de uma revisão de Fonte
## 20261017124500 — descoberta somente-leitura do recibo de materialização

A [migração](../supabase/migrations/20261017124500_materialization_receipt_discovery.sql),
criada com `supabase migration new`, acrescenta
`public.discover_course_part_materialization_receipts_for_actor_v1`, que localiza as
tentativas de materialização de parte do próprio ator num curso quando a resposta
se perdeu antes do corpo e o `requestId` interno não é conhecido. A leitura é estreita:
mesma operação do writer (`materialize_course_authoring_part_v2`), guarda de acesso
idêntica à do writer, recorte pela chave primária `(actor_id, request_id)` e filtro
opcional pelo `authoringPartId` gravado no próprio resultado. Nada é materializado,
apagado ou reaproveitado, nenhum recibo é alterado e nenhum CAS é relaxado. A leitura
devolve os candidatos vigentes, os expirados e a contagem de recibos cujo formato não
confere; nunca elege a tentativa mais recente nem trata ausência como ausência de
efeito. O campo `recuperacao` de `materializar_parte` passa a aceitar, além da
referência exata devolvida pelo erro, o curso e a microssequência como forma de
localizar a tentativa perdida: a união continua fechada e exclusiva com os argumentos
de produção, e o catálogo humano avança para `11.4.0`. O manifesto avança para
`20261017124500` e declara
`course-authoring-part-materialization-receipt-discovery-v1`.
A leitura é paginada por chave estável, com continuação opaca devolvida ao
autor: as tentativas vigentes precedem as expiradas, os totais são do recorte
inteiro — nunca do tamanho da página — e o recorte continua explícito mesmo
quando só parte dele cabe numa resposta.


A [migração](../supabase/migrations/20261016171317_course_source_anchor_capacity.sql),
criada com `supabase migration new`, substitui o teto fixo de oito identidades de
Âncora por revisão de fonte por dois contratos nomeados: até 64 identidades e até
128 KiB de âncoras na mesma revisão. A guarda vive no produtor oficial
`private.execute_course_source_command_without_interventions_v1`, já usado tanto
pelo comando avulso quanto pelo pacote de fontes; não há trigger na tabela.
Revisões que não ampliam o volume de dados, reduções de trechos e retiradas de
âncoras continuam aceitas mesmo quando o acervo herdado já supera o orçamento. O lote de comandos do pacote e a
seleção de âncoras por vínculo permanecem como estavam, e nenhuma capacidade nova
é declarada: o manifesto avança para `20261016171317`.

O teto vale para o estado corrente da fonte: fontes e âncoras são registros
correntes, e a chave estrangeira `(course_id, source_id, source_revision)` com
cascata move as âncoras junto com a revisão da fonte. A leitura de uma fonte
devolve esse acervo corrente, sem histórico cumulativo de revisões, e continua
limitada pelo próprio guard de 256 KiB, que permanece a última proteção da leitura.
No ensaio com 64 identidades, trechos de conferência e oito PDFs ativos, a
leitura coube no orçamento; essa medição não substitui a verificação de cada acervo.
Uma recusa chega ao autor como `course_source_anchor_capacity_reached` (409) ou
`course_source_anchor_budget_exceeded` (413), com a mensagem do produtor, sem
orientar a dividir a fonte, duplicar o PDF ou remover âncoras usadas.

## 20261016162436 — transporte normalizado do plano curricular

A [migração](../supabase/migrations/20261016162436_planning_transport_deduplication.sql)
move o construtor do plano curricular para `private.build_course_instructional_plan_for_actor_v1`,
que passa a receber a representação pedida. `public.get_owned_course_instructional_plan_for_actor_v3`
e `..._v4` continuam devolvendo a árvore completa e mantendo o limite de 1835008 bytes; a nova
`public.get_owned_course_instructional_plan_for_actor_v5`, restrita a `service_role` como as
anteriores, publica as microssequências dos lotes apenas com identidade, posição de produção,
caminho curricular e contagem de unidades, marcadas com `payloadEncoding`. Em modo compacto as
explicações são materializadas apenas no currículo, sem duplicação nos lotes; o guard mede a representação realmente pedida — sem elevar
limite algum — e o adapter do runtime reconstrói os campos a partir do currículo antes de validar
o transporte, falhando claramente diante de marca ausente, referência órfã ou campo obrigatório
ausente. O manifesto avança para `20261016162436`.

## 20261016071003 — folhas da base normalizadas na validação de fundamentação do parecer

A [migração](../supabase/migrations/20261016071003_grounded_report_leaf_normalization.sql)
reescreve `private.course_pedagogical_report_grounded_v1` para reduzir o custo da
validação de fundamentação do parecer sem mudar veredicto algum. A conferência de que toda citação
pertence à base refazia a varredura de todas as folhas da base para cada citação
do parecer; cada trecho citado e cada folha da base passam a ser normalizados uma
única vez, com deduplicação, em CTEs materializadas, e a pertinência compara
somente os valores distintos. A segunda condição — o escopo próprio mínimo por
check `sufficient` — permanece literalmente igual, assim como a normalização
(NFC, `btrim`, colapso de espaços e caixa baixa) e o critério que exclui resposta
esperada, identificadores e enums de controle. Assinatura, volatilidade,
`search_path` e ACL são preservados, nenhuma capacidade nova é declarada e o
manifesto avança para `20261016071003`.

## 20261016022810 — retorno autoral de erro nas práticas

A [migração](../supabase/migrations/20261016022810_practice_error_feedback_catalog.sql), criada com `supabase migration new`, atualiza a impressão do catálogo de componentes para os campos opcionais `blanks[].feedback` e `targets[].feedback`. A versão do catálogo permanece a mesma: as políticas de componentes, os dados dos cursos e as inspeções existentes não são transformados. O manifesto avança para `20261016022810`, preservando a lista de capacidades e a correspondência entre a revisão exigida pelo cliente e a última migração do ensaio de restauração.

O leitor apresenta o retorno apenas para a lacuna avaliada como incorreta, incluindo os equivalentes aceitos, ou para o item fora de posição. O contrato de autoria e a observação pedagógica descrevem essas condições. A migração e o runtime devem ser promovidos no mesmo corte, porque o cliente confere a impressão do catálogo. Antes da aplicação hospedada, manter backup verificável, ensaiar a restauração e conferir a preservação dos dados; a mudança não autoriza editar cursos para preencher os campos opcionais.

## 20261015021933 — declaração de aplicações em várias microssequências

O arquivo foi criado pelo `supabase migration new` (CLI v2.120.0).
A [migração](../supabase/migrations/20261015021933_contextual_design_course_scope_applications.sql)
estende `public.apply_course_design_command_for_actor_v3` para aceitar, em
`set_study_unit_applications`, o escopo `course` com o próprio curso como
alvo. Cada unidade do lote é localizada pela identidade no curso e declara a sua
microssequência; o escopo corrente `didactic_microsequence` continua exigindo
que as unidades pertençam ao alvo, e `apply_study_unit_configuration` segue
aceitando somente esse escopo, sem consumidor humano para o lote de curso.
A correção de prosa invalida `design_application` das unidades alteradas e a
guarda de "introdução anterior" valida o curso inteiro; sem o escopo de curso,
duas microssequências que perdiam a introdução na mesma correção não tinham
nenhuma ordem de comandos capaz de restaurá-las. O lote é atômico: a guarda roda
depois de todas as aplicações e uma recusa reverte tudo. Conteúdo literal,
versões das unidades, fontes, posições, identidades, configuração aplicada e
origem editorial permanecem; unidades omitidas ficam intactas. A validação
pedagógica passa a observar as microssequências presentes no lote. O manifesto
avança para `20261015021933` e declara
`contextual-design-course-scope-applications-v1`.

## 20261014143125 — recuperação somente-leitura da materialização de Parte

A [migração](../supabase/migrations/20261014143125_materialization_receipt_recovery.sql)
acrescenta `public.get_course_part_materialization_receipt_for_actor_v1`, o leitor
focal do recibo da materialização. Quando a resposta de `materializar_parte` se
perde, o erro `course_write_uncertain` devolve `courseId`, `requestId` e a
operação, e nenhuma ferramenta consumia essa referência. O leitor consulta o
recibo pela identidade original — ator, curso e tentativa — sem exigir o hash
usado por mapa e desenho; por isso não relaxa
`public.get_course_change_receipt_for_actor_v1`, que continua obrigando o hash.
Ele disputa o mesmo lock de tentativa do materializador
(`pg_try_advisory_xact_lock` sobre `course-change-request:`), de modo que, se a
escrita original ainda o segura, o estado é **em voo** e a tentativa é preservada.
Recibo vivo da operação `materialize_course_authoring_part_v2`, do curso
esperado, devolve o próprio recibo idempotente (**confirmado**); sem recibo
visível o estado é **sem registro**; e recibo vencido que ainda existe é
**expirado**. Nenhum estado materializa, apaga ou reaplica: ausência e expiração
não são prova de reversão e exigem reconciliar o conteúdo focal antes de qualquer
nova alteração. Acesso e autorização correntes são conferidos em cada leitura, e
`requestId` pertencente a outra operação ou a outro curso é recusado sem revelar
a origem. A execução permanece restrita ao `service_role`, com `search_path`
fixo. O manifesto avança para `20261014143125` e declara
`course-authoring-part-materialization-receipt-v1`.

## 20261013120000 — leitura positiva ancorada no material do alvo

A [migração](../supabase/migrations/20261013120000_grounded_report_target_material.sql)
reescreve `private.course_pedagogical_report_grounded_v1`, a função que confere
a leitura positiva do parecer de inspeção. Um juízo `sufficient` das dimensões
de conteúdo — `alignment`, `evidence`, `representation`, `feedback` e
`sufficiency` — passa a exigir a citação do texto efetivamente apresentado no
próprio alvo: conteúdo, pergunta, alternativas e retornos. Antes, a barreira
aceitava qualquer trecho da base, e a primeira Unidade, cujo contexto só existia
na Explicação compartilhada, podia ser declarada suficiente citando a Explicação,
o título da Unidade ou o nome de um pacote. Na leitura corrente, título, plano,
declaração de autoria, envelope do componente (`id`, pacote e versão) e a
Explicação compartilhada, quando o alvo é a Unidade, identificam ou declaram, mas
não demonstram a apresentação; a Explicação tem alvo próprio. A dimensão de
realização da configuração permanece no escopo do alvo, com identidade, citações
e material apresentado.

O material da leitura é a projeção acessível do texto apresentado — conteúdo,
pergunta e itens da resposta. O retorno por alternativa entra por cima dessa
projeção, que o omite (`options[].feedback`, contrato existente), e não se
presume apresentação onde o pacote não projeta: enums de controle (modo e
critério de seleção, `kind`, modo de resposta) não são material. As folhas que o
envelope guarda para avaliar (`answer`, `acceptedAnswers`, `distractors`,
`answerIds`, `id`, `targetInstanceId`, `targetPath` e `misconceptionId`) ficam
fora: valor de lacuna ainda oculto não conta como ensino; em lacuna por escolha
os distratores podem aparecer como opções, mas isolados não demonstram a
apresentação. O conteúdo é lido depois de preparado, com as lacunas mascaradas
como o estudante as vê. A barreira SQL percorre os campos de dados dos recursos,
da resposta e dos retornos, descarta as mesmas folhas e os enums de controle
conhecidos do contrato de resposta e mantém o retorno por alternativa; é uma
aproximação sem as projeções de pacote do runtime JavaScript. Ela nunca fundamenta suficiência na resposta
esperada nem em identificadores, mas ainda pode aceitar outra folha interna, ou
uma ocorrência que a projeção acessível mascara no alvo da lacuna — o domínio é a
regra de referência e este guarda reduz o espaço, sem fechá-lo sozinho. Bases sem
material no alvo (sintéticas ou legadas) preservam a leitura anterior — caem no
escopo de identidade e citações, e um escopo vazio não reprova. A assinatura da
função não muda; `create or replace` preserva proprietário e ACL, o `revoke`
repetido mantém a propriedade explícita caso a ordem de instalação mude, e a
função segue imutável com `search_path` fixo.

O pacote de inspeção separa os apoios declarados no conteúdo (`apoios`) dos que o
Estudo oferece contextualmente (`apoiosDoHost`), cuja lista vem da mesma fonte de
dados da UI, `src/resources/studySupport.js`; não se afirma ausência de apoio só
porque a autoria não declarou o recurso, e a calculadora executa o que o estudante
digita sem ler o enunciado, preencher respostas ou avaliar a atividade. A citação
exigida é um trecho distintivo e relevante: comprova ancoragem textual, não
suficiência nem pertinência, e o juízo semântico e a inspeção visual continuam
necessários — a barreira não adota limiar de tamanho de citação. A Explicação
compartilhada não é duplicada por alvo; a instrução aponta para
`basis.microsequence.explanation`, que já viaja na base, e mantém `inicio` e
`percurso` para confrontar continuidade.

Não há transformação nem reparo de dados: entidades, revisões de curso, pareceres
de inspeção, revisões humanas, fontes e permissões permanecem como estão. O
manifesto avança para a revisão `20261013120000` sem declarar capacidade nova: a
assinatura, o formato e o envelope do parecer permanecem, e o que muda é o critério
de aceitação da leitura positiva, agora mais estrito. A alteração do esquema e a
correspondente no domínio JavaScript integram a mesma candidata: a validação
precisa conferir a paridade entre as duas leituras — suficiente exige o material
do alvo e recusa título, envelope, plano ou Explicação compartilhada —, além da
instalação e da atualização do esquema.

Esta entrada descreve a candidata local, não uma implantação hospedada.

## 20261007234650 — reuso da base na leitura de inspeção

Pelas fontes (leitura do SQL), a expressão do hash de inspeção e o payload
reavaliavam as bases de conteúdo e pedagógica do mesmo alvo dentro da requisição,
e o estado recalculava a base apenas para derivar o hash. A contagem exata de
avaliações em execução não foi medida; o que existe é um A/B local em PGlite com
payload idêntico, sem contagem de runtime e sem latência hospedada. Esta migração
concentra a regra do hash em
`private.course_ai_inspection_hash_of_bases_v1` e a do estado em
`private.course_ai_inspection_state_of_hash_v1`; o hash, o estado e o payload
passam a consumir a mesma base já calculada dentro da requisição.

Não há transformação nem reparo de dados: entidades, revisões de curso, pareceres
de inspeção, revisões humanas, fontes e permissões permanecem como estão, e não
existe cache entre requisições. O contrato observável não muda — `basisHash`,
`pedagogicalBasis`, `inspection` e o payload são idênticos antes e depois —,
assim como a volatilidade `stable`, o `security definer` e o `search_path` das
funções correntes, que continuam existindo e apenas passaram a usar os helpers.
O manifesto declara a revisão `20261007234650` mantendo as mesmas capacidades,
porque nenhuma capacidade nova é exposta.

A migração foi integrada e implantada em 2026-10-08 pelo
[PR 437](https://github.com/fabio-ara/AraLearn/pull/437), merge
`ebf7c9a0295c403ec51599c4dfdb657c35f39ee1`: o esquema na revisão
`20261007234650` está aplicado no ambiente hospedado, com 248 migrações e
nenhuma pendente, e a verificação hospedada passou. A validação conferiu
equivalência de payload para os estados `current`, `pending`, `unregistered` e
objeto ausente, em alvo de unidade e de Explicação, além da preservação de ACL,
volatilidade e dados no upgrade. Os gates automáticos da integração somaram 916
asserções pgTAP, paridade de 740 objetos e 585 passagens Playwright.

## 20261005120000 — pacote transacional de Fontes

A migração candidata aplica metadados, âncoras, vínculos e estilo de uma fonte
num único comando transacional (`apply_source_bundle`), atendendo ao defeito em
que uma fonte era criada antes de uma âncora inválida ser recusada. O pacote
reutiliza `private.execute_course_source_command_core_v1` por sub-comando dentro
da mesma transação: qualquer falha reverte tudo e o recibo externo
(`execute_course_source_bundle`) mantém a repetição idempotente pelo mesmo
`requestId`.

Não há transformação nem reparo de dados: fontes, âncoras, vínculos, papéis,
pessoas e demais registros permanecem nos mecanismos existentes. A migração
acrescenta as funções `private.execute_course_source_bundle_core_v1` e
`public.execute_course_source_bundle_for_actor_v1` (execução restrita a
`service_role`) e amplia o check de operações do recibo (`v18`), preservando
todas as operações já aceitas. O manifesto declara a revisão `20261005120000` e
o recurso `course-source-atomic-bundle-v1`, mantendo os recursos anteriores.

Esta entrada descreve a candidata local, não uma implantação hospedada. A
validação deve verificar atomicidade (entrada inválida sem gravação parcial),
rollback no último passo, repetição idempotente e conflito de revisão em
repetição cega, além da instalação e atualização exigidas para a promoção.

## 20260930010000 — ordem curricular na base de inspeção

A [migração](../supabase/migrations/20260930010000_pedagogical_basis_study_order.sql)
corrige a leitura da ordem das unidades em
`course_pedagogical_basis_v1`. A posição está na entidade persistida, separada
do conteúdo. A base passa a expor essa posição e ordenar as unidades por ela,
em vez de procurar um campo ausente no conteúdo e acabar ordenando pelos
identificadores.

Como a base integra o hash de inspeção, reordenar unidades desatualiza os
pareceres de IA pertinentes. A inclusão da posição também muda as bases
anteriores com unidades, mesmo quando sua ordenação já coincidia com a
curricular. Os pareceres salvos são preservados; a migração não troca seus
hashes para declará-los atuais. Conteúdo, configuração, fontes, revisão humana
e controles de acesso permanecem nos mecanismos existentes.

As provas previstas para esta mudança abrangem leitura, invalidação por ordem
e preservação de microssequências independentes, além da instalação e atualização
do esquema. O [encerramento da v10](revisao-v10-estudo-implementacao.md) registra
sua inclusão na entrega publicada.

## 20260929100247 — identidade do catálogo nas políticas de componentes

Uma política de componentes pode conservar escolhas válidas e ainda apontar
para uma versão anterior do catálogo. A
[reconciliação](../supabase/migrations/20260929100247_reconcile_component_policy_catalog_versions.sql)
atualiza essa identidade nas políticas compatíveis com `1-fca7730b`, preservando
escolhas, autoria, escopos e datas. Ela confere o catálogo e suas regras antes de
alterar os registros e verifica a preservação dentro da mesma transação.

Políticas incompatíveis interrompem a atualização para investigação. O manifesto
passa a identificar a revisão `20260929100247`.

## 20260929082030 — conjuntos equivalentes na análise de autoria

As mesmas opções de um parâmetro podem ser gravadas em ordens diferentes. A
[migração](../supabase/migrations/20260929082030_canonicalize_authoring_analytics_parameter_sets.sql)
ordena os conjuntos válidos segundo o catálogo antes de agrupá-los na leitura de
análise de autoria. Assim, opções equivalentes participam do mesmo grupo, com
contagem de unidades distintas.

A leitura conserva origem, motivo e escopo da escolha. Os registros aplicados
permanecem intactos; a normalização ocorre na consulta usada também pela
comparação e pela exportação. O manifesto avança para `20260929082030`.

## 20260928125507 — gravação de conjuntos vazios e calibração pendente

O [escritor instrucional](../supabase/migrations/20260928125507_contextual_design_writer_edges.sql)
passa a conservar `[]` ao ordenar um conjunto sem elementos. Isso mantém a
escolha explícita de dispensar dimensões de variação, admitida pela migração
anterior.

A falta de calibração contextual recebe o código próprio `PD410`, permitindo
distingui-la do conflito com uma condição de pesquisa. A mudança atualiza a
função de gravação e o manifesto, preservando as configurações já armazenadas.

## 20260928120000 — variação da prática com conjunto vazio

Quando a prática planejada dispensa variação entre oportunidades, a autoria
precisa registrar essa decisão. O
[catálogo de parâmetros](../supabase/migrations/20260928120000_allow_empty_practice_variation_dimensions.sql)
passa a admitir o conjunto vazio em `required_practice_variation_dimensions`.
Ausência e valor nulo continuam indicando calibração pendente.

A atualização conserva os doze parâmetros, seus valores padrão, escopos e
versão `1.2.1`. Altera apenas a definição e a quantidade mínima de elementos
desse conjunto. O manifesto acrescenta a capacidade
`empty-practice-variation-dimensions-v1` e identifica a revisão `20260928120000`.

## 20260928110000 — realização da configuração e replay da inspeção

A [migração](../supabase/migrations/20260928110000_configuration_realization_inspection.sql)
e suas provas de origem tratam da realização da configuração e da recuperação
de pedidos já confirmados. O manifesto passa a
identificar esta revisão e a capacidade `configuration-realization-inspection-v1`,
totalizando 53 capacidades. O catálogo de componentes permanece igual.

`valid_course_ai_inspection_report_v1` conserva a leitura de pareceres históricos
sem `checks` ou com as cinco dimensões anteriores. A nova função
`complete_course_ai_inspection_report_v1` exige seis dimensões, incluindo
`configuration`, para a completude atual. `course_ai_inspection_pending_v1` usa
essa distinção nas operações que já exigiam inspeção satisfatória. O estado
`current` continua indicando a atualidade da base; um parecer histórico não
ganha uma avaliação fictícia nem se torna inválido por não conter a sexta dimensão.

`record_course_ai_inspection_v1` exige seis dimensões para nova gravação depois
de conferir o recibo. O novo RPC interno
`get_course_ai_inspection_receipt_for_actor_v1`, exclusivo de `service_role`,
permite recuperar a tentativa exata antes de comparar a base atual. A recuperação
confere acesso, ator, curso, operação e hash do pedido, mantendo o bloqueio por
tentativa. Pareceres antigos continuam recuperáveis após outro parecer ou
mudança da base, sem sobrescrever o resultado posterior. Novas gravações
preservam a conferência da base e dos trechos citados. A referência opaca já
carrega a identidade necessária; não há novos controles a preencher pelo produtor.

Não há tabela, coluna ou backfill, nem reescrita dos pareceres e recibos existentes.
As leituras conservam a base pedagógica integral; o recibo compacto continua
sem cópia da base ou do parecer e sujeito ao limite de 64 KiB. A sexta dimensão
registra um juízo contextual sobre a realização da configuração; sua presença
não certifica qualidade ou aprendizagem.

## 20260928100000 — catálogo BPMN e manifesto de inspeção

O catálogo conserva os 34 componentes e passa a refletir as regras estáticas dos eventos BPMN, com exemplo coerente e distinção entre leitura de conteúdo existente e nova autoria. Sua identidade é `1-fca7730b`, fingerprint `sha256:e97467a8e1a1fb436f743a1d9fae39e686b1537211e68d66ab61f6c339223475`. A projeção SQL deriva do registro canônico; nenhuma migração já aplicada foi reescrita.

O manifesto passa a exigir esta revisão depois da correção do recibo de inspeção. Os recursos e assinaturas existentes permanecem, sem converter conteúdo dos cursos ou modificar configurações aplicadas. Os dois arquivos novos foram criados pelo CLI e ordenados após o histórico remoto; seus identificadores expressam essa ordem, não uma data de execução futura.

## 20260928094500 — recibo compacto da inspeção pedagógica

O comando de inspeção deixa de duplicar a base pedagógica e o parecer no recibo sujeito ao limite compartilhado de 64 KiB. A entidade conserva o parecer completo; as consultas conservam conteúdo, configuração aplicada, dependências e fontes. A resposta de gravação devolve o parecer e seus metadados, sem repetir a base.

A repetição de um pedido verifica autorização, identidade e hash antes de reconstruir o parecer a partir do mesmo pedido, conservando revisão e timestamp originais mesmo após outra inspeção. Recibos antigos e dados de curso não são reescritos. Testes com a constraint literal cobrem bases e pareceres Unicode maiores que o limite, rollback, replay histórico, conflito e acesso; a [prova focal](https://github.com/fabio-ara/AraLearn/blob/3d2de2b4571602388524257a484dc9040078eb7d/docs/evidencias/revisao-v10/autoria/ms9-inspecao-088.md) distingue execução local de implantação hospedada.

## 20260928093000 — manifesto da produção autônoma focal

A revisão do manifesto passa a identificar o contrato da primeira parte autônoma, introduzido por `20260928090000_autonomous_first_part.sql`. As duas funções de gravação preservam a exigência de mapa aprovado como padrão; o serviço pode permitir um mapa em rascunho quando deriva essa autorização do mandato explícito do processo. O parâmetro não é oferecido ao autor e não cria aprovação humana. Autorização, comparação de revisões e recibos permanecem na mesma transação.

A migração de fechamento avança a revisão declarada pelo manifesto e sincroniza a identidade do catálogo após a orientação compartilhada sobre a função de títulos, legendas e instruções. O catálogo conserva seus componentes. O escritor do mapa passa também a exigir cobertura declarada por cada microssequência antes da aprovação; rascunhos continuam aceitando essa pendência para edição incremental. A alteração não modifica conteúdo, preferências da conta ou estado de revisão dos cursos existentes.

## 20260917232000 — validação focal por dependência pedagógica

A produção parcial valida as unidades novas ou substituídas juntamente com as unidades preservadas das mesmas microssequências. Unidades de outras microssequências da parte deixam de participar da validação apenas por compartilharem o mesmo lote operacional. A conclusão explícita continua validando o acumulado completo da parte.

A alteração não migra conteúdo nem preenche metadados antigos. Unidades legadas permanecem legíveis e preservadas; seus metadados só entram numa operação focal quando o alvo realmente pertence à mesma microssequência ou quando outra relação pedagógica persistida exige essa dependência.

## 20260917105911 — edição curricular com planejamento legado ausente

Microssequências anteriores ao plano de explicação permanecem legíveis, com a ausência indicada como pendência. Alterar outro ramo preserva essa ausência, o conteúdo e suas fontes, sem fabricar propósito ou revisão. A exceção vale apenas para microssequências que já existiam sem esse campo; não permite criar uma microssequência sem plano nem apagar um plano existente.

A aprovação do mapa exige resolver os planos ausentes. O diagnóstico de planejamento exigido é uma pendência de autoria, não uma indisponibilidade temporária. A migração altera as funções de validação e escrita, preservando dados, versões, autorização, comparação de revisões e recibos existentes.

## 20260916031133 — produção incremental com conclusão acumulada

A materialização recebe as unidades novas ou explicitamente substituídas e a ordem final completa da parte. Unidades omitidas conservam conteúdo, fontes, identidade e configuração aplicada; a alteração de posição avança somente a posição e sua versão. O repertório e seus vínculos precisam existir antes da produção. A conclusão confere a cobertura, as formas explicativas e a prática no conjunto acumulado, respeitando as configurações aplicadas às unidades preservadas.

A coluna opcional `materialization_complete` distingue fragmentos novos da conclusão. Seu valor nulo conserva a interpretação dos dados anteriores. Os escritores mantêm autorização, comparação de versões, recibos e efeitos na mesma transação; uma falha não deixa uma parte intermediária gravada. A leitura de inspeção expõe as aplicações e configurações persistidas necessárias ao preparo seguinte.

## 20260916030333 — intervenções editoriais e arquivos das bases pendentes

As origens genéricas `gpt` passam a `ai`. Intervenções consecutivas da mesma origem formam uma sequência; uma gravação sem mudança material não acrescenta intervenção. Dados anteriores conservam as origens conhecidas e declaram o histórico incompleto, sem reconstruir uma sequência que não foi registrada.

As bases de observações pendentes participam da contagem de referências dos arquivos. A coleta só libera bytes sem uso pelo conteúdo vigente ou por outra base necessária. Cópias e restaurações conservam as distinções entre conteúdo, origem, inspeção e revisão.

## 20260916030020 — reconciliação da explicação com o percurso

A explicação pode declarar seus trechos por recurso e localizador, ligando-os ao repertório, aos requisitos e ao papel que exercem: introdução, retomada, prévia, exemplo ou apoio. A reconciliação identifica a base examinada e torna lacunas ou localizadores desatualizados explícitos. Explicações antigas permanecem legíveis; a nova materialização exige a reconciliação pertinente antes de concluir o percurso.

## 20260916025635 — prática avaliável na nova autoria

Os escritores de autoria rejeitam a criação de novas respostas `aralearn.response.open` e exigem avaliação e feedback local nas práticas. O pacote permanece no runtime para leitura, restauração e preservação do legado. Editar outro campo de uma unidade legada não exige substituir sua resposta como efeito colateral.

## 20260916025342 — inspeção semântica por IA vinculada à base

O parecer é persistido separadamente do conteúdo e da revisão humana, com a identidade da base examinada. Mudanças materiais no objeto ou em suas fontes tornam o parecer insuficiente para a versão nova. O registro usa autorização, comparação da base e recibo idempotente; registrar o parecer não atribui à IA uma edição que ela não fez. Dados anteriores não recebem inspeção fictícia.

## 20260916025032 — observação autoral com múltiplos alvos e decisão explícita

Uma observação conserva identidade única e incidências independentes em explicações e unidades. Bases anteriores privadas permanecem disponíveis enquanto necessárias à comparação. A leitura da fila devolve referências para recuperar o conteúdo literal de cada alvo; não duplica todas as bases em cada página da fila.

A decisão confere a versão da observação, do conjunto de alvos e das bases apresentadas. Aprovar alguns alvos conserva as pendências restantes; confirmar tecnicamente uma correção não as aprova. O encerramento terminal remove o texto operacional dispensável e conserva somente metadados limitados por 14 dias para reconciliação e idempotência. A migração preserva observações antigas de alvo único sem agrupar textos semelhantes nem inventar conteúdo anterior.

Conflitos de comparação, versão, estado, incidência e base usam `PT409`, como os demais conflitos de negócio. A captura de serialização nativa e os envelopes existentes permanecem preservados; o cliente recebe HTTP 409 e precisa reler o estado antes de uma nova decisão.

## 20260911232152 — alcance da revisão da explicação durante a produção

O hash da explicação passa a excluir vínculos de análise instrucional
(`instructional_analysis_unit`) e requisitos de prática (`evidence_requirement`),
incluindo seus enunciados e fontes exclusivas. Produzir esses elementos conserva
a revisão da base e de suas dependentes. Texto, objetivo, dependências, escopo
curricular e fontes pertinentes continuam materiais; o alcance das unidades
permanece completo.

As marcas atuais recebem o hash correspondente ao alcance corrigido, mantendo
pessoa, data e versão inspecionada. Marcas desatualizadas não são reescritas:
quando somente os vínculos excluídos causavam a diferença, o hash pode voltar a
coincidir com a declaração original. Alterações materiais restantes continuam
desatualizadas; rascunhos e conteúdos sem declaração não recebem revisão.
Conteúdo, aplicações, recibos e direitos de acesso permanecem preservados.

A migração exige a definição precursora esperada e estabiliza os dados com
bloqueios de escrita na mesma transação da transformação e do avanço de
`schemaRevision` para `20260911232152`. A espera por bloqueios é limitada a cinco
segundos e cada comando, a cinco minutos; falhas revertem a transação. Antes da
aplicação hospedada, são exigidos backup verificável, ensaio de restauração e
upgrade com conferência das marcas e dos dados úteis preservados. Testes locais
de preservação e rollback não substituem essa prova hospedada.

## 20260910134141 — cobertura curricular de cópias independentes

A cópia remapeia a cobertura das microssequências para os itens de escopo do
novo curso. Nas cópias existentes com referências órfãs, o reparo usa os vínculos
locais de cobertura já remapeados e exige correspondência completa e inequívoca.
Isso recupera a edição estrutural sem depender do estado posterior da origem.

O reparo avança as versões das microssequências afetadas, do plano e do curso,
e coloca o plano em rascunho para nova inspeção. Conteúdo explicativo, unidades,
fontes, arquivos, observações, acessos e declarações de revisão permanecem.
Associações insuficientes ou ambíguas interrompem a migração atomicamente.
A revisão do manifesto identifica esse contrato; antes da aplicação hospedada,
a restauração e o ensaio do upgrade devem conferir os dados úteis preservados.

## 20260910054749 — aplicações existentes e prática planejada

Esta mudança permite registrar, em unidades já existentes, a prática planejada
que ainda está ausente ou parcialmente realizada. Na produção completa, o
servidor continua exigindo a cobertura prevista, a quantidade mínima de
oportunidades e sua variação. Tecnicamente, um núcleo privado compartilhado
valida as declarações, e o escritor escolhe o modo da operação sem acrescentar
campo aos canais de autoria.

A migration preserva os vínculos e dados do curso, snapshots, fontes e revisão.
Referências, oportunidades duplicadas, operação invariável, componentes, acesso,
calibração e versões continuam protegidos. Testes PGlite com escritores e
validadores SQL reais cobrem registro fiel, aplicação parcial, preservação,
recibos e recusas atômicas; não substituem integração autenticada ou prova
hospedada. O manifesto avança para exigir esta revisão no corte.

## 20260908105357 — leitura de origens autorizadas para cópia

Ao preparar uma cópia, o serviço precisa ler somente cursos próprios ou com
permissão explícita para essa operação. As chamadas anteriores alcançavam
funções intermediárias, ou *wrappers*, cujo acesso já havia sido revogado. A
migração acrescenta `list_copyable_courses_for_actor_v1`, mantendo a origem
compartilhada sob a autoridade do proprietário.

O leitor reutiliza a política e a projeção atuais, valida o perfil do ator e filtra a autorização antes do limite e do cursor. A consulta por UUID devolve o mesmo envelope de lista; curso ausente ou sem permissão produz lista vazia, sem metadados privados. Ser público ou estar disponível apenas para estudo não concede cópia. Testes transacionais cobrem esses casos, a paginação, as concessões exclusivas ao serviço e a preservação dos registros. Não há transformação de cursos, arquivos, fontes ou decisões de revisão.

## 20260908023156 — impressão regenerada do catálogo de pacotes

O catálogo de componentes é gerado a partir dos pacotes instalados. Uma impressão
digital, ou *fingerprint*, permite conferir se a projeção anunciada pelo servidor
corresponde a esse catálogo. A verificação automática encontrou a impressão
desatualizada; reexecutar o gerador manteve os pacotes e atualizou somente
`RESOURCE_PACKAGE_CONTRACT_FINGERPRINT`. A projeção SQL passa a anunciar essa
impressão para a descoberta do contrato, mantendo a versão `1-70b27609`, a ordem,
as referências e as opções do catálogo.

O bloco SQL foi produzido por `renderResourcePackageCatalogSql()`. A migração exige revisão e fingerprint anteriores exatos, compara versão/opções e metadados da função após a substituição e não regrava políticas, conteúdo, snapshots ou decisões de revisão. O manifesto avança para distinguir o backend com a projeção sincronizada. Testes focais exercitam preservação e rollback quando a origem diverge ou as opções sofreriam alteração incidental. A igualdade dessa impressão é um contrato de sincronização; não constitui evidência de eficácia pedagógica.


## 20260908020737 — conflito de revisão na leitura das citações

Quando um cliente pede citações a partir de uma revisão antiga, ele precisa reler
o estado corrente antes de continuar. A consulta passa a comunicar essa situação
como conflito HTTP 409, representado por `PT409` no banco. A mensagem, a assinatura
e as guardas de acesso e revisão humana permanecem; os dados e as decisões de
acesso ou revisão conservam seu estado.

A falha foi reproduzida pelo gate SQL de conflitos: a nova leitura ainda levantava `40001`, reservado à serialização nativa. O teste focal agora exerce esse CAS diretamente, além do inventário de guardas e da preservação dos envelopes nativos. Fixtures de acesso público, citações e áudio aprovam seu conjunto exclusivamente sintético pelo RPC de sessão do proprietário; política de arquivo e presença de vínculo não substituem revisão. Chamadas SQL posicionais de metadados tipam o argumento JSON para distinguir os overloads; clientes continuam usando argumentos nomeados.


## 20260908003749 — ausência de atribuição em Fontes

Ao consultar um trecho que ainda não possui fonte atribuída, o cliente recebe uma
lista vazia, `items: []`.
A função escalar que resolve a atribuição produzia uma linha composta nula no
`FROM`; a agregação transformava essa ausência em item com identidade e versão
nulas, recusado corretamente pelo cliente. O filtro por identidade da atribuição
corrige a leitura para item do plano, unidade e explicação, sem inventar versão,
apagar vínculos existentes ou confundir alvo inexistente com alvo sem fontes.

A mesma migração corrige a codificação das mensagens de erro do ramo manual da
explicação. As funções preservam assinaturas, autorização e permissões. Não há
transformação dos dados armazenados. Testes sintéticos locais distinguem os três
alvos sem atribuição, atribuição existente, alvo inexistente e mensagem UTF-8.

Salvar conteúdo idêntico com a primeira atribuição vazia pode avançar a revisão
do curso pela proveniência, conservando conteúdo e versão da microssequência.
O recibo informa a versão real; o avanço do curso não significa que a entidade
foi reescrita. Essa distinção é coberta na prova local, sem afirmar revisão humana
de conteúdo real ou aplicação hospedada.

## 20260908002120 — edição manual da explicação

Esta mudança permite que a pessoa proprietária edite somente a explicação da
microssequência que está inspecionando, preservando o restante do curso.

A composição existente recebe um ramo focal para a pessoa proprietária editar
somente a explicação da microssequência inspecionada. O serviço exige versão da
microssequência e revisão do curso, conserva pai, posição, demais campos e vínculos
bibliográficos atuais, e confirma conteúdo e proveniência na mesma transação.
Não aceita esse ato como MCP ou assistência por provedor, nem como edição de
metadados do curso. As assinaturas das operações de unidade e composição seguem
com seus usos existentes; o novo argumento obrigatório distingue o ramo manual
de apoio, sem resolução ambígua por parâmetros opcionais.

O recibo confirma identidade, versão e origem humana **do ato manual**, além de
preservar a resposta original para a mesma identidade de solicitação. Isso não
atribui autoria humana à microssequência inteira nem constitui aprovação. A
coluna protegida de revisão conserva a decisão anterior; o hash material torna
a aprovação não atual. A leitura corrente não fornece um novo histórico durável
de autoria do apoio: a interface só afirma edição manual confirmada após receber
o recibo correspondente.

A migração não transforma dados existentes. Provas sintéticas locais cobrem
CAS, replay, recusa de mudança de escopo/fontes, preservação de unidades e revisão,
e permissões do serviço; clientes e publicação hospedados permanecem no gate final.

## 20260907222912 — Explicação compartilhada e revisão humana

Cada microssequência passa a ter uma explicação compartilhada, preparada uma
vez e consultada por suas unidades.

A microssequência corrente conserva `explanationPlan` e uma `explanation` com
título e recursos do catálogo comum. Materializar uma parte exige um apoio por
microssequência produzida; unidades, aplicações e vínculos são confirmados na
mesma transação e no recibo existente. Uma falha do apoio desfaz o lote. Salvar
o mapa preserva a explicação existente e altera somente sua proposta.

`content_review` é metadado protegido, separado do conteúdo importável. O corte
mantém o acervo anterior sem revisão registrada; novas microssequências e cópias
começam como rascunho. A aprovação exige a sessão atual do aplicativo da pessoa
proprietária, unidades e apoio produzidos e a impressão do conjunto inspecionado.
OAuth, Actions/MCP, importação e correção não concedem aprovação. Replay recupera
a decisão original; divergência da base retorna HTTP 409, sem rebase automático.

A base inclui conteúdo ordenado, aplicações, dependências existentes, fontes e
âncoras usadas e arquivos efetivamente vinculados. Alteração material torna a
aprovação não atual; uma alteração independente não invalida outro recorte.
Leituras de estudantes, citações, arquivos e cópias compartilhadas respeitam a
elegibilidade no servidor. A pessoa proprietária continua inspecionando o rascunho.
O marcador de revisão pendente permite ao cliente conservar a cópia local anterior.
Não há snapshot aprovado paralelo no servidor nem decisão humana retroativa.

A base literal de Analytics/exportação conserva metadados de fontes e âncoras
retiradas quando uma atribuição corrente ainda as referencia. Isso evita uma
referência pendente por omissão do inventário sem apagar o vínculo ou reativar a
fonte. Retiradas sem uso ficam ausentes. Esse DTO de comparação não carrega status:
a leitura de fontes continua sendo a superfície que informa retirada/conferência;
a presença na base não certifica disponibilidade nem verificação.

O alvo de proveniência `microsequence_explanation` reutiliza fontes, ocorrências,
bibliografia e acesso a PDF/áudio. A projeção de revisão não expõe identificadores
privados da pessoa revisora. O manifesto declara 50 capacidades em ordem canônica.
Provas transacionais locais cobrem upgrade, autoridade, replay, conflito focal,
atomicidade, leitura elegível e cópia; publicação hospedada e clientes reais
continuam sujeitos aos gates da candidata integrada. Essas provas não demonstram
aprendizagem nem substituem a inspeção humana do conteúdo.

## 20260907031059 — declaração do contrato de conflitos HTTP 409

Antes de publicar site e funções, a implantação precisa confirmar que o banco
reconhece a nova resposta para conflitos.

O manifesto passa a anunciar `course-business-conflicts-http-409-v1`, com 48
capacidades em ordem canônica e `contractVersion: 1`. A declaração exige o
manifesto 20260905163000 e a migration de conflitos 20260907013604 aplicada,
incluindo o código PT409 no leitor corrente de fontes. Somente o corpo do
manifesto muda; identidade, proprietário, permissões e demais metadados da
função são conferidos dentro da transação. Dados e escritores permanecem.

A comparação hospedada e o ensaio de restauração exigem a revisão e as
capacidades exatas; a cadeia pendente termina nesta declaração. A migration
não reaplica a transformação dos conflitos nem substitui a prova de restauração.

## 20260907013604 — conflitos de aplicação com resposta finita

Quando duas operações partem de uma revisão que já ficou antiga, o cliente deve
receber uma resposta finita e reler o estado antes de tentar novamente. A
migration `20260907013604_business_conflicts_use_http_409.sql` passa a representar
esses conflitos por `PT409`, correspondente ao HTTP 409. Usar `40001` nesses
pontos podia manter a mesma consulta em repetição no transporte. As guardas de
revisão, locks, permissões e recibos permanecem.

A transformação transacional se limita a 43 assinaturas correntes, com contagens
prévias verificadas: 69 pontos de conflito e sete capturas ampliadas. Ela preserva
os metadados das funções e os oito códigos JSON dos envelopes `PGRST`, incluindo
o tratamento de serialização nativa. Nenhuma tabela de dados é modificada. A API
reconhece o novo SQLSTATE como `stale_course_state`; banco e Edge devem ser
promovidos de forma coordenada.

O teste `supabase/tests/024_business_conflicts_test.sql` verifica leitura com
revisão divergente e atual, autorização, ausência de escrita nas leituras, os dois
caminhos de captura, rollback e idempotência. Os testes dos comandos afetados
conservam os casos de conflito. Essas provas locais e a validação HTTP no corte
hospedado examinam etapas complementares da mudança; o procedimento de
backup/restauração continua próprio da implantação.

## 20260905163000 — ordem canônica das capacidades

Um banco restaurado pode ordenar texto de formas diferentes conforme sua
configuração linguística. Esta mudança torna estável a comparação do manifesto.

O manifesto conserva suas 47 capacidades e as ordena com collation `C`, sem
depender da configuração linguística do banco restaurado. O complemento não
altera conteúdo, permissões ou arquivos. A verificação das fronteiras passa a
exigir o leitor de analytics v4, que substituiu v3 na etapa de comparação.

## 20260905162000 — grupos de ajustes e catálogo 1.2.1

A apresentação separa explicações, prática, leitura e estilo, conversa e
produção. A migração verifica as doze definições anteriores e altera somente
rótulos e grupos. Identidades, tipos, valores, escopos, padrões e definições
operacionais permanecem iguais. A restrição do catálogo é atualizada e a
imutabilidade volta a valer dentro da mesma transação.

O leitor publica 1.2.1. O escritor reconhece também snapshots 1.2.0 com a mesma
semântica, conservando sua versão literal; registros já aplicados não são
reescritos. O manifesto exige 47 capacidades na revisão 20260905162000.

## 20260905154944 — base de autoria, comparação e exportação

Para comparar escolhas de autoria, a exportação passa a levar consigo a base
curricular à qual as contagens se referem.

Analytics v4 inclui a base curricular do curso, os inventários declarados e as
escolhas solicitadas e aplicadas. A projeção distingue ausência de declaração,
não aplicabilidade e valor zero. Leituras e exportações vinculam identidade,
escopo e revisão; uma revisão concorrente interrompe o resultado.

Comparações entre cursos próprios apresentam diferenças factuais e seus
alvos. Igualdade de inventário não certifica equivalência semântica ou eficácia
pedagógica. A exportação preserva o documento didático literal e a base de
autoria, sem anexar observações pessoais, identificadores de ator ou URLs
assinadas de arquivos.

## 20260905145236 — cópias independentes e referências de arquivos

O proprietário pode copiar seu curso. Outra pessoa precisa de permissão de
cópia explícita, separada da leitura; concessões anteriores começam com essa
permissão desabilitada. A cópia cria um curso independente com conteúdo,
planejamento, parâmetros, fontes e referências úteis, sem copiar progresso,
observações pessoais ou concessões de acesso da origem.

A confirmação usa revisão e identidade do pedido para evitar uma segunda
cópia após resposta perdida. PDFs e áudios mantêm referências físicas com
controle de acesso lógico por curso. A remoção de um curso preserva arquivos
ainda referenciados por outra cópia; a última referência participa da limpeza
retomável. Não há exclusão geral por prefixo desses arquivos.

O conjunto das três migrações foi ensaiado sobre backup restaurado e aplicado
localmente, conservando os digests das 25 tabelas de dados úteis anteriores.
As provas focais não representam implantação hospedada ou aceite da release.

## 20260905125617 — reorganização de partes e entrada contextual da inspeção

A reorganização reutiliza o escritor de partes existente para dividir, reunir
e reordenar agrupamentos de microssequências. O ajuste torna a ordem determinística
e preserva IDs, hierarquia, conteúdo, fontes, decisões aplicadas e snapshots
históricos das unidades. Revisão concorrente é recusada; recibos recuperam o
resultado original sem repetir a mudança.

O leitor de inspeção v2 recebe a opção `latest_updated`. Ela escolhe, dentro do
escopo autorizado e da revisão solicitada, a unidade com atualização mais recente;
empates seguem a ordem curricular. A página e seus cursores continuam usando essa
ordem. A opção não se combina com âncora ou cursor explícitos e exige direção
forward. Chamadas anteriores conservam os defaults. As três assinaturas antigas
foram substituídas, sem overload paralelo nem tabela ou lista temporal nova.

A migração altera funções e conserva 599 objetos classificados no inventário e
44 capacidades no manifesto. O upgrade foi ensaiado sobre backup local restaurado,
e a prova SQL focal passou 46 verificações de reorganização, preservação histórica,
paginação, concorrência e permissões. A revisão foi aplicada localmente; isso não
certifica implantação hospedada ou jornada conversacional em cliente externo.

## 20260905114027 — áudio e ferramentas do catálogo

O curso passa a guardar a configuração explícita de voz e uma biblioteca privada
de áudio. As faixas usam hash, tamanho e tipo do arquivo; o catálogo também
preserva seu nome legível. WAV PCM e MP3 têm limite de 20 MiB por arquivo e
compartilham a cota de 64 MiB do curso com os PDFs.

A ingestão prepara uma reserva, confere os bytes armazenados e confirma a
identidade sob a revisão e o recibo do pedido. Retentativas conservam a mesma
intenção; envios expirados e remoções mantêm a identidade necessária à limpeza.
Uma exclusão de curso não admite que um upload tardio recrie objetos. A remoção
do arquivo conserva as referências das faixas, que passam a indicar indisponibilidade.

O proprietário pode consultar a biblioteca. Outros leitores recebem somente a
configuração de reprodução e os áudios vinculados à unidade autorizada. O acesso
público exige também a escolha explícita de arquivos disponíveis no curso.
URLs assinadas duram 60 segundos; revogação impede novas autorizações, sem
prometer retirar bytes já recebidos ou invalidar retroativamente uma URL emitida.

O catálogo gerado acrescenta áudio e quatro ferramentas compatíveis, totalizando
38 pacotes. A migração atualiza a versão das políticas correntes e conserva
literalmente as decisões históricas, referências, conteúdo, rascunhos e recibos.
Não acrescenta um segundo escritor de composição nem credenciais ao curso.

O upgrade foi ensaiado sobre backup local restaurado em contêiner sem rede.
Testes de banco verificam permissões, cotas, concorrência e recuperação; testes
de transporte distinguem prova simulada de leitura e reprodução reais. A revisão
`20260905114027` aplicada localmente não certifica implantação hospedada. A cópia
independente completa de cursos e arquivos será integrada à sua operação própria.

## 20260905101903 — referências e vínculos contextuais

O curso passa a definir o estilo das referências geradas. A fonte mantém sua
identidade e conserva o texto manual separadamente dos metadados bibliográficos.
Os nomes anteriormente informados em um campo único são preservados como nomes
literais, sem deduzir sobrenomes, instituições ou autoria adicional.

Os papéis efetivos pertencem a cada vínculo; o cadastro guarda somente sugestões
para novos usos. A migração transporta os papéis conhecidos para os vínculos
existentes e atribui identidades estáveis a esses usos. Uma obra pode aparecer
mais de uma vez no mesmo item, com relações, localizadores e trechos diferentes.
As âncoras podem identificar o arquivo lógico, independentemente da URL assinada.

Edição e reorganização mantêm a atribuição; ocorrências textuais conservam a
citação literal e seu contexto. A leitura resolve o trecho no catálogo de
componentes e sinaliza ambiguidade. Retirar um arquivo conserva sua referência
lógica; aposentar uma fonte mantém as citações já vinculadas. A exclusão de um
alvo com referências exige resolução explícita desses vínculos.

As leituras de fontes usam `aralearn.course-sources.v3`; as citações de Estudo
usam `aralearn.course-study-citations.v2`. O escritor corrente, suas permissões,
controle de revisão e recibos continuam sendo a única via de alteração. As
colunas substituídas são removidas após a conversão dos dados úteis.

Antes de aplicar, restaure um backup em ambiente isolado e ensaie a atualização
com dados existentes. Os testes de upgrade e SQL verificam conservação,
retentativa, conflitos, referências incompletas e permissões. O manifesto desta
etapa é `20260905101903`; a aplicação local não certifica a migração hospedada.

## 20260905094108–20260905095110 — decisão histórica e aplicação corrente

O escritor anterior registrava a configuração aplicada em mais de uma forma, e
uma delas perdeu o campo que identificava seu tipo. A preparação abaixo repara
essa diferença antes da atualização.

A preparação `20260905094108_normalize_applied_design_discriminator.sql`
identifica a forma produzida pelo escritor anterior e acrescenta o discriminador
que uma expressão SQL omitia. Nenhum valor, identidade ou horário é reinterpretado.
Formas desconhecidas interrompem o corte para reconciliação. A ordem dessa
preparação antes de `20260905094109_preserve_applied_design_on_focal_edits.sql`
é obrigatória no upgrade.

A decisão pedagógica histórica passa a ser preservada literalmente nas edições.
O core da composição conserva a aplicação semântica corrente somente quando
conteúdo, exceto o título, e posição na estrutura continuam idênticos. Mudanças
substantivas invalidam essa aplicação, sem apagar a decisão histórica. O wrapper
deixa de reescrever a data e de supor validade pelos componentes usados. Analytics
consome a aplicação corrente mantida pelo escritor. Aplicações que já estavam
fora da análise corrente permanecem excluídas após a mudança de critério.

A correção `20260905095110_correct_applied_design_discriminator.sql` agrupa
explicitamente o acesso ao objeto nas duas expressões de materialização e
comparação. Novas aplicações persistem o discriminador obrigatório, e o
constraint rejeita estados inválidos em vez de aceitar resultado SQL desconhecido.
Não há novo histórico universal, coluna de conteúdo ou caminho alternativo.

Antes do corte, mantenha backup privado com restauração ensaiada, confira a lista
completa e a ordem das migrations e valide o manifesto dessa etapa `20260905095110`.
Não remova a preparação nem marque uma migration como aplicada sem executá-la.

No banco local, os testes focais de materialização e edição passaram 46
verificações, e o manifesto passou 25. Incluem discriminação válida, título sem
alterar a decisão, prosa alterada com snapshot preservado e aplicação invalidada,
Analytics, repetição do recibo e conflito de revisão. As fixtures são revertidas
ao terminar. Essas provas não certificam a aplicação hospedada.

## 20260905091101 e 20260905092640 — catálogo único de componentes

O catálogo de componentes do banco passa a ser gerado pelo mesmo registro usado
pelo domínio e pelos clientes. Opções, versão e fingerprint dos esquemas são
projetados juntos; uma leitura corrente sem o fingerprint esperado ou com valor
divergente é rejeitada. As identidades e versões dos 33 pacotes permanecem
compatíveis. O parágrafo aceita a forma textual existente e a nova forma rica,
sem converter nem resumir o texto armazenado.

A migration `20260905091101_generated_resource_package_catalog.sql` atualiza
somente a versão do catálogo nas preferências correntes. Conserva valores,
origens, justificativas, horários, conteúdo e snapshots históricos. O preflight
rejeita referências removidas ou uma revisão de runtime inesperada, em vez de
descartar uma escolha existente. O catálogo gerado é conferido por
`scripts/syncResourcePackageCatalog.mjs` e pelo validador do runtime.

A correção incremental `20260905092640_deduplicate_rich_paragraph_catalog.sql`
deduplica a definição matemática no esquema rico, usando referências internas.
Atualiza o fingerprint e o manifesto sem alterar tabelas de conteúdo ou decisões.
A primeira migration, já aplicada localmente, permanece intacta.

O ensaio de upgrade PGlite passou três verificações: migração compatível,
preservação literal dos dados úteis e recusa dos estados incompatíveis. O
inventário real do banco local conservou os mesmos 552 objetos classificados.
Essa prova local não substitui backup, restauração ensaiada e conferência das
migrations pendentes antes da aplicação hospedada.

## 20260905083846 — escolha automática na aplicação contextual

Quando uma escolha fica delegada ao assistente, a produção precisa resolvê-la no
contexto da unidade e registrar o valor escolhido e seu motivo.

A migration `20260905083846_contextual_automatic_design_application.sql` permite
que a materialização existente selecione valores automáticos no contexto da
unidade, registrando valor, origem e motivo no snapshot v2. Parte, lote e pausa
mantêm escopo de curso e valores independentes, sem exigir gravação prévia da
intenção delegada. Somente parâmetros cujo catálogo admite unidade podem gerar
atribuição local. Uma condição fixa conserva valor, origem, motivo e escopo;
conflitos de pesquisa precisam ser resolvidos antes de aplicar.

Conteúdo, escolhas e recibo permanecem na mesma transação e revisão. A repetição
de uma requisição confirmada retorna o recibo; uma nova requisição com revisão
antiga falha. A correção não altera dados existentes. Antes de aplicar, mantenha
backup com restauração ensaiada e confira que somente as migrations esperadas
estão pendentes; o manifesto final deste recorte é `20260905083846`.

O ensaio transacional passou 16 verificações. Após a aplicação local,
`009_runtime_manifest_test.sql` e
`015_contextual_automatic_design_application_test.sql` passaram 41 verificações,
incluindo aplicação pelo writer público, rejeição sem conteúdo parcial, fixação
preservada e resposta perdida. Fixtures sintéticas são revertidas ao terminar;
essa evidência não declara implantação hospedada.

## 20260905080544 — parâmetros por escopo e perfis de autoria

Uma decisão de desenho pode valer para diferentes partes do curso e pode ser
delegada ou fixada pela pessoa.

A migration `20260905080544_scoped_authoring_preferences_and_profiles.sql` projeta
o catálogo único 1.2.0, distingue intenção automática de valor fixo e substitui
os leitores e escritores de desenho e Analytics por contratos v3. Atribuições
existentes conservam valor e justificativa; o modo é derivado da origem anterior.
Condições de pesquisa incompatíveis são expostas e bloqueiam aplicação silenciosa.

Snapshots existentes passam ao contrato v2 mantendo somente o que foi registrado:
catálogo 1.0.0 para quatro parâmetros ou 1.1.0 para seis, com motivo nulo quando
ausente. Não se acrescentam escolhas retroativas, nem se alteram conteúdo,
versões ou aplicações. Recibos de desenho são migrados para permitir reconciliar
uma resposta perdida mesmo após a substituição das RPCs.

Perfis pertencem à conta, com até 32 nomes distintos e preferências tipadas.
CRUD usa revisão corrente e recibos existentes de 14 dias. A aplicação compara
as revisões do curso e do perfil, copia preferências e conserva exceções, salvo
remoção explicitamente selecionada. Pesquisa fica protegida. Reaplicação
equivalente é inócua; excluir ou editar o perfil não altera as cópias.

Antes do corte, confira as migrations pendentes e mantenha backup com restauração
ensaiada. Formatos históricos desconhecidos bloqueiam a migração para investigação.
O ensaio transacional de upgrade passou sete verificações; o banco local aplicado
passou 77 verificações focais em `009_runtime_manifest_test.sql` e
`014_authoring_preferences_and_profiles_test.sql`. Essas provas locais não
certificam implantação hospedada.

## 20260905062817 — identidade e acesso público

Esta mudança permite que cada pessoa escolha um identificador e que o
proprietário disponibilize um curso explicitamente ao público.

A migration `20260905062817_public_course_access_and_identity.sql` introduz identificadores escolhidos pelas pessoas e leitura pública de cursos. Perfis conservam UUID e avatar; o identificador inicial fica vazio até a escolha. Os nomes anteriores são preservados em `private.person_profile_identity_migration_backup`, sem permissão para clientes nem leitor de runtime. Cursos existentes e novos permanecem privados por padrão.

A publicação exige confirmação do proprietário e política explícita de arquivos. O bucket continua privado. Exceções de arquivo prevalecem sobre as da fonte; estas prevalecem sobre a política do curso. As RPCs públicas projetam somente dados de estudo. Visitantes não precisam de conta; pessoas autenticadas podem enviar suas próprias observações, sem editar o curso.

O vínculo das cópias próprias existentes migra para `courses.copy_origin`, antes da remoção da tabela de vínculos e do comando que criava cópias automaticamente. A projeção pública exclui essa origem. A recuperação é somente leitura: confirma o alvo ainda próprio por origem e hash da edição inicial, informa as revisões atuais e não reaplica o rascunho. Falta de prova produz `unresolved`, preservando a pendência local.

### Preflight e recuperação operacional

Antes de aplicar, é obrigatório manter backup verificado do banco e dos objetos necessários, com restauração ensaiada em ambiente descartável. Confira a lista de migrations pendentes e a revisão do manifesto. A aplicação é transacional e rejeita vínculos cujo proprietário diverge do ator ou cuja origem é o próprio alvo; esses casos exigem reconciliação comprovada antes do corte. Não deduza uma pessoa pelo nome ou e-mail e não descarte mappings incompatíveis para fazer a migration passar.

Não execute reset em um ambiente com dados a preservar. Uma reversão que restaure o escritor anterior depende do backup ensaiado e de uma janela de manutenção; trocar apenas o código não recompõe o schema retirado. O arquivo privado de nomes e `copy_origin` preservam dados úteis à migração, sem manter um caminho alternativo de runtime.

### Verificação focal

- `supabase test db supabase/tests/009_runtime_manifest_test.sql` verifica o manifesto e as fronteiras correntes.
- `supabase test db supabase/tests/011_public_course_access_test.sql` verifica identificadores, grants, publicação, negações, observações e acesso aos PDFs com fixtures sintéticas em transação.
- O ensaio de upgrade usa os arquivos `tests/fixtures/sql/011_public_access_upgrade_seed.sql`, `011_public_access_upgrade_preflight.sql`, `011_public_access_upgrade_assert.sql` e `011_public_access_upgrade_cleanup.sql`, nessa ordem relativa à aplicação da migration: seed e preflight antes; assert e cleanup depois. Eles usam uma lista literal de UUIDs reservados e ficam fora da descoberta normal dos testes do banco.

No ensaio local, passaram 63 verificações do estado final, 17 de upgrade e 2 de falha fechada. A recuperação foi comprovada também sem recibo temporário, após retirada da unidade e após remoção da origem, conservando o alvo próprio. Essa prova local não substitui a conferência do manifesto e dos clientes no ambiente de implantação.

## 20260905070040 — guarda de upload de avatar

Antes de guardar um avatar, o serviço confere se a sessão e o caminho do arquivo
pertencem à mesma pessoa.

A migration `20260905070040_fix_person_avatar_storage_profile_guard.sql` retira da policy de inserção do Storage a consulta direta a `person_profiles`, cuja leitura ampla foi revogada. Reutiliza a guarda protegida existente, que valida sessão, perfil e exclusão de conta sob lock. As condições de proprietário, caminho e bucket permanecem. Nenhum diretório de perfis é aberto.

O teste `supabase/tests/012_person_avatar_storage_policy_test.sql` passou 16 verificações locais: upload e leitura próprios, busca no contexto do curso, relação de compartilhamento, negações para outra pessoa e visitante, sessão expirada e bucket privado. Ele exercita policies com identidades sintéticas em transação; a transferência de bytes depende da jornada real de Storage.

## 20260905070507 — metadados atômicos e projeção de citações

Ao salvar título e objetivo junto do conteúdo, toda a mudança precisa ser
confirmada ou desfeita como uma unidade.

A migration `20260905070507_atomic_course_metadata_and_public_citations.sql` estende o comando existente de composição com `courseMetadata: {title, objective}` opcional. Título, objetivo, entidades e atribuições usam a mesma transação, revisão esperada e recibo. A edição focal de unidade rejeita metadados do curso. A ausência do argumento conserva as chamadas existentes e seus hashes; as assinaturas substituídas são retiradas.

A projeção de citações deixa de expor `verificationExcerpt`, preservando o valor útil na tabela privada. O preflight confere as definições que serão transformadas e falha se os pontos esperados não existirem; não aplica uma reescrita parcial silenciosa.

## 20260905071622 — política pública de PDF independente da apresentação da referência

A migration `20260905071622_separate_public_file_policy_from_citation_display.sql` corrige a autorização de um PDF explicitamente liberado quando a fonte apresenta somente a citação. Para cursos públicos, a autorização segue a política de arquivo, fonte e curso, nessa precedência. A visibilidade editorial continua controlando a citação e sua URL; o acesso privado compartilhado conserva sua regra de link. O bucket continua privado e a assinatura exige autorização no servidor.

O teste focal `supabase/tests/013_atomic_course_metadata_test.sql` passou 28 verificações locais sobre as duas últimas correções: gravação somente de metadados, combinação com entidades e atribuições, idempotência, conflito de revisão, propriedade, rollback integral, chamadas sem o novo argumento, projeção anônima sem trecho privado e PDF autorizado por exceção do arquivo. Todos os dados sintéticos são revertidos pela transação de teste.

Estas correções são incrementais. Antes de aplicá-las, mantenha o backup e o ensaio de restauração exigidos acima, confira a lista exata de migrations pendentes e valide o manifesto final `20260905071622`. Não execute reset nem seed de upgrade sobre um ambiente que já recebeu estas migrations. As provas SQL locais e as jornadas com clientes reais complementam-se; nenhuma delas declara a implantação hospedada concluída.

## Fechamento histórico da revisão v7 — 2026-09-24

Esta seção preserva o estado ao término da revisão v7. Seus contratos e
contagens pertencem àquela etapa, encerrada pela migração
[`20260924185630`](../supabase/migrations/20260924185630_revisao_v7_runtime_contract.sql).
As mudanças posteriores aparecem no início deste registro; a sexta dimensão
de inspeção, por exemplo, foi acrescentada em `20260928110000`. Para o uso
vigente, consulte [autoria por MCP](autoria-mcp.md) e
[componentes didáticos](componentes-didaticos.md).

### Catálogo e migrações de conteúdo

O registro corrente contém 34 packages: 31 de conteúdo e três de resposta
(`choice`, `gap` e `ordering`). As entradas de resposta aberta e os packages
separados de consulta não fazem parte do catálogo corrente nem possuem caminho
de execução autoral.

O upgrade temporário de conteúdo preserva conteúdo, fontes, ocorrências e
campos não envolvidos na conversão. Ele conserva snapshots originais no
mecanismo de recuperação e aborta a transação em falha. A migração de tabela
retira dados de apresentação e conserva sua semântica; a forma corrente usa
`title`, `legend` e `note`, sem `layout`, `prompt` ou `caption` no contrato da
tabela.

TeX é uma entrada autoral delimitada: o subconjunto seguro é convertido para a
AST interna. Uma AST válida já persistida pode ser conservada; renderização e
acessibilidade usam a AST, não TeX livre.

### Autoria e materialização

O catálogo humano compartilhado de MCP e Actions é `8.0.0`, com 56 tarefas.
`salvar_parte` continua organizando microssequências em agrupamentos
operacionais. `materializar_parte` trabalha com foco de uma microssequência por
chamada; o servidor deriva a parte, IDs de instâncias, versões correntes e
posições finais quando omitidos. Unidades omitidas permanecem e uma referência
de unidade identifica a substituição.

### Auditoria

`registrar_inspecao` exige as cinco dimensões `alignment`, `evidence`,
`representation`, `feedback` e `sufficiency`, com justificativa e *quotes* que
existam na base focal. O parecer é vinculado a versão e `basisHash`; mudança da
base exige atualização. O relatório é semântico e não é garantia de qualidade
pedagógica ou aprendizagem. Os experimentos com prompts, contratos e novas
materializações continuam em revisão, sem conclusão geral.

### Áudio e calculadora

Áudio em publicação, compartilhamento e materialização nova precisa ser arquivo
ativo com tipo, tamanho e hash verificados e política de acesso compatível. Voz
nativa continua ensaio de reprodução local/remoto, sem seek ou duração
confiáveis; não substitui arquivo guardado. A reprodução de arquivo usa mídia
HTML quando os metadados permitem posição e duração. A calculadora mantém
teclado acessível, Enter para calcular, Limpar e foco no campo.

As provas locais e a migration `20260924182348_revisao_v7_audio_readiness.sql`
verificam as guardas de áudio e os metadados. Elas não certificam implantação
hospedada, pronúncia, qualidade pedagógica ou aprendizagem.
