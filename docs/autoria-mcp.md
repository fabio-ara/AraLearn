# Autoria pelo MCP

Para configurar a conexão sem entrar nos detalhes do protocolo, siga [Conectar seu assistente](conectar-assistente.md) ou abra **Configurações → Conectar assistente** no AraLearn.

Um assistente externo descobre as operações oferecidas pelo AraLearn antes de consultar ou alterar um curso. O [Model Context Protocol (MCP)](https://modelcontextprotocol.io/specification/latest) padroniza essa comunicação: o serviço apresenta ferramentas, argumentos e resultados, e o cliente as chama conforme o trabalho autorizado.

No AraLearn, as ferramentas permitem criar cursos, planejar o percurso, produzir e corrigir explicações e unidades, tratar fontes, áudios, observações e acesso. O curso permanece salvo no AraLearn e pode ser aberto em **Estudo** pelo link devolvido pela tarefa. A pessoa pode editar diretamente textos de unidades e da explicação no próprio Estudo, além de usar [Assistência por IA](assistencia-por-ia.md) no aplicativo.

## Como o assistente verifica o ensino

A Explicação apresenta o assunto como um capítulo autônomo. As unidades ensinam o programa mesmo quando a Explicação fica fechada. O assistente lê cada tela antes de consultar a solução, compara a paráfrase com a passagem da fonte e localiza a primeira premissa que o estudante teria de adivinhar.

Na revisão, o assistente considera outra situação compatível com os mesmos dados. Se a resposta mudar, ele identifica a condição que falta, limita a conclusão ou explica a incerteza que o estudante precisa reconhecer. Depois aplica a relação em um caso novo e confere se a tarefa e cada comentário ainda fazem sentido. Um parecer consistente registra o julgamento de quem leu o material. A aprendizagem do estudante exige evidência própria.

No percurso de revisão, a confirmação curta reúne uma conclusão no confronto. Quando há prática, o assistente inclui em `evidence` trechos da tarefa e do retorno da mesma prática. Para avaliar a Explicação, inclui também uma passagem do capítulo. Uma lacuna exige registrar o problema, corrigir a origem e reler. Quando o mapa e a descrição do público divergem, o assistente deve indicar o conflito e verificar o que as unidades já ensinaram.

## Tarefas disponíveis

O catálogo público `aralearn.human-authoring-tasks`, na versão **13.0.0** do código local, está definido em [courseHumanTasks.js](../supabase/functions/_shared/aralearn-authoring/courseHumanTasks.js) e contém **49 ferramentas**. O ambiente publicado mantém a versão do catálogo efetivamente implantada até que a mesma revisão seja promovida. O protocolo MCP anunciado pelo servidor é `2025-11-25`. Cada definição reúne nome, argumentos e resultado; os schemas estruturados são gerados dessa fonte.

`consultar_componentes` aceita `{}` para descobrir o catálogo em páginas de oito. A primeira consulta dispensa `continuacao`; quando a decisão exige a lista completa, o cliente segue `temMais` e `continuacao` até a última página. Operações extensas também retornam continuações, que devem ser percorridas antes de considerar a leitura completa.

Referências devolvidas pelo serviço identificam objetos, versões, páginas ou pedidos. Uma referência é **opaca** quando o cliente deve devolvê-la exatamente como a recebeu; o servidor resolve as identidades internas e confere novamente a autorização. Nomes antigos de perfis, preferências pessoais de autoria e rotas substituídas não fazem parte do catálogo.

Há 13 ferramentas de leitura:

| Leitura | Uso |
| --- | --- |
| `consultar_acesso` | Ler visibilidade, política de arquivos, pessoas autorizadas, cópia e política de revisão do curso próprio. |
| `consultar_repertorio_instrucional` | Ler unidades de análise, requisitos de evidência, vínculos e aplicações salvas. |
| `comparar_cursos` | Comparar inventário, configuração e medidas de dois recortes próprios, sem certificar equivalência pedagógica. |
| `exportar_autoria` | Exportar o conteúdo literal e a análise de um recorte próprio; percorrer todas as continuações. |
| `retomar_curso` | Localizar ou retomar um curso pelo título, conservando o recorte e preparando a continuação. |
| `consultar_planejamento` | Ler o mapa por continuação, um foco ou o resumo com a referência vigente. |
| `preparar_materializacao` | Conferir a estrutura e o preflight de um candidato sem gravar. |
| `consultar_configuracao` | Comparar configuração solicitada e aplicada em um escopo. |
| `consultar_observacoes` | Ler observações e o estado das incidências por alvo. |
| `preparar_revisao` | Preparar a leitura do percurso, a inspeção avulsa ou a triagem resumida por alvo. |
| `consultar_fontes` | Ler fontes, âncoras e vínculos em páginas. |
| `consultar_componentes` | Buscar componentes didáticos e ler o contrato exato do escolhido. |
| `consultar_audios` | Consultar a biblioteca de áudios do curso. |

Há 36 ferramentas de escrita:

| Escrita | Uso |
| --- | --- |
| `definir_visibilidade` | Tornar o curso público ou privado, com escolha explícita sobre arquivos. |
| `alterar_acesso` | Conceder ou revogar acesso de uma pessoa identificada, com escolha sobre cópia. |
| `definir_acesso_arquivos` | Escolher herança, restrição ou disponibilidade de arquivos de uma fonte. |
| `definir_politica_revisao` | Escolher entre conteúdo completo salvo e somente conteúdo revisado. |
| `manter_unidade_analise` | Criar, editar ou remover uma unidade de análise do repertório. |
| `manter_requisito_evidencia` | Criar, editar ou remover um requisito. Ao editar `representacoes`, envie a lista completa do percurso a substituir. Omitir um percurso preserva sua lista. Para limpar, envie `[]` nele. O objeto `{}` conserva os dois percursos. |
| `vincular_repertorio_instrucional` | Salvar a seleção expressa de análise e evidências de uma microssequência. |
| `registrar_aplicacoes_instrucionais` | Registrar aplicações de conhecimentos nas unidades inspecionadas. |
| `aplicar_configuracao_instrucional` | Aplicar a intenção às unidades existentes com calibração explícita. |
| `ajustar_orientacao` | Salvar ou retirar a orientação editorial do objeto corrente. |
| `ajustar_componentes` | Definir disponibilidade, exclusões e preferências de componentes em um escopo. |
| `alterar_curso` | Renomear ou alterar o objetivo do curso. |
| `excluir_curso` | Preparar e confirmar a exclusão de um curso próprio, com o ciclo de vida dos arquivos. |
| `salvar_ramo_curricular` | Incluir ou editar módulo, lição ou microssequência por recorte. |
| `mover_ramo_curricular` | Mover ou reordenar um ramo preservando descendentes e identidades. |
| `duplicar_ramo_curricular` | Duplicar conteúdo, descendentes e vínculos úteis no mesmo curso. |
| `remover_ramo_curricular` | Remover um ramo e seus descendentes, preservando fontes compartilhadas. |
| `reordenar_unidades` | Salvar a ordem completa das unidades de uma microssequência. |
| `copiar_curso` | Preparar e confirmar uma cópia privada independente, vinculada à geração corrente da conta. |
| `criar_curso` | Criar um curso privado com título e objetivo; em conta protegida, preparar e confirmar na chamada seguinte. |
| `aprovar_mapa_curricular` | Registrar a aprovação humana expressa sobre a versão do mapa inspecionada. |
| `salvar_mapa_curricular` | Salvar o rascunho do mapa curricular e devolver a referência de aprovação. |
| `salvar_parte` | Dividir, reunir ou reordenar partes de produção sem mudar o currículo. |
| `materializar_parte` | Gravar as unidades de uma microssequência ou consultar a recuperação da tentativa. |
| `ajustar_configuracao` | Fixar valores, delegar parâmetros automáticos ou restaurar herança em lote atômico. |
| `registrar_observacao` | Acrescentar uma observação autoral com um ou vários alvos. |
| `registrar_inspecao` | Registrar leitura ou parecer de IA vinculado à base lida. |
| `decidir_observacao` | Aprovar o conteúdo vigente ou encerrar uma observação nos alvos e versões apresentados. |
| `editar_observacao` | Alterar o texto de uma observação sem modificar o conteúdo do curso. |
| `salvar_explicacoes` | Produzir ou corrigir bases explicativas e suas fontes. |
| `aplicar_correcoes` | Aplicar um conjunto coerente de correções já revisado. |
| `retomar_correcao` | Reconciliar conteúdo, fila e tentativa original sem reescrever a correção. |
| `declarar_revisao` | Registrar ou retirar a declaração humana expressa sobre o conteúdo salvo referenciado. |
| `manter_fonte` | Manter ou retirar fonte, âncoras, verificação e vínculos de proveniência. |
| `incorporar_pdf_como_fonte` | Guardar um PDF anexado à conversa como fonte. |
| `guardar_audio` | Guardar um arquivo WAV PCM ou MP3 na biblioteca do curso. |

`retomar_curso`, `preparar_materializacao`, `salvar_parte` e `materializar_parte` aceitam o campo `processo` com a referência do mandato vigente, calculada a partir da conta, do curso e das condições atuais. Como alternativa explícita para um curso, `autonomo: true` permite produzir com o mapa em rascunho. Os dois campos não podem ser combinados. O [processo por tarefa](parametros-de-autoria.md#resolução-com-curso-e-mandato) explica a diferença entre mandato, configuração do curso e ausência de perfis ou parâmetros manuais pessoais.

As operações de escrita são validadas contra o estado atual. Uma mudança concorrente exige releitura; uma resposta perdida é conferida pelo prazo do pedido ou pelo recibo da tarefa antes de qualquer repetição.

## Resultados, links e rotas de estudo

Uma tarefa bem-sucedida devolve `result`, com o que ocorreu, e pode incluir `deepLink`, `nextDecision` e `context`. O MCP entrega os dados estruturados nas próximas chamadas e também uma representação textual para a conversa.

O `deepLink` aponta para a rota pública `#/estudo/...` do objeto. Quando há `links`, cada destino contém `relation`, `target`, `label`, `url` e, se disponível, `revision`; o primeiro corresponde ao `deepLink`. A relação distingue conteúdo, observações, fontes, planejamento e configuração. Ao abrir o endereço, o Estudo verifica revisão, disponibilidade e autorização. Um endereço sem acesso não escolhe outro curso.

## Arquivos da conversa

Para guardar um anexo da conversa, o servidor recebe um endereço temporário e os dados do arquivo. O ChatGPT utiliza descritores temporários; o servidor confere origem, prazo, tipo e conteúdo, bloqueia redirecionamentos e descarta a URL transitória. Apenas um arquivo por chamada é aceito no AraLearn.

`incorporar_pdf_como_fonte` aceita documentos PDF de até 20 MiB, isto é, 20 × 1.048.576 bytes. O documento é guardado quando existe a intenção de mantê-lo como fonte. `guardar_audio` aceita WAV PCM ou MP3 de até 20 MiB e mantém o arquivo na biblioteca do curso, sem sintetizar nem transcrever. Documentos e áudios compartilham a cota de 64 MiB por curso.

Publicar, compartilhar ou materializar áudio exige uma faixa ativa com tipo, tamanho e hash conferidos. A [composição pelo MCP](ferramentas-calculo-e-consulta.md#composição-no-mcp) relaciona essas referências aos componentes.

## Fluxo de conversa

A retomada localiza o curso e recupera o contexto do trabalho em andamento. A pessoa pode começar pelo mapa, por uma explicação, por uma unidade ou por uma correção. O serviço fornece o recorte e as referências necessárias às operações seguintes. O [fluxo comum](fluxos-prompts-e-contratos.md) relaciona planejamento, autorização e revisão.

Na conversa conectada, a pessoa indica o curso e o objeto. O assistente lê o conteúdo atual antes de propor uma mudança. A declaração de revisão acontece por `declarar_revisao`, sobre o conteúdo inspecionado; o aplicativo não declara revisão automaticamente a partir de uma edição ou de um parecer.

Uma **parte** agrupa microssequências para produção e pode ser reorganizada sem mudar o currículo. `salvar_parte` recebe as referências das microssequências na ordem desejada e conserva títulos, intenções e progressões para inspeção.

## Repertório e materialização

Antes de gravar unidades, o assistente relaciona o que a explicação desenvolve ao que o percurso deverá ensinar e praticar. O **repertório instrucional** identifica conhecimentos introduzidos, utilizados ou retomados. A **reconciliação** associa cada componente ou passagem da explicação à sua função no ensino. O [fluxo de produção](fluxos-prompts-e-contratos.md#repertório-acumulado) detalha esse preparo.

A gravação coordenada das unidades e dos registros de produção é chamada de **materialização**. `preparar_materializacao` recebe as mesmas propostas usadas na escrita e confere explicação, repertório, requisitos, configuração, fontes, componentes e cobertura. O estado `ready` indica prontidão estrutural; `blocked` lista as causas. A referência de preparo identifica o candidato conferido sem armazenar um rascunho.

`materializar_parte` recebe o foco de uma microssequência e as unidades novas ou explicitamente alteradas. Identidades, versões de pacotes e posições finais podem ser derivadas pelo servidor. `unidade` identifica uma unidade existente a substituir; sem ele, cria uma nova. Unidades omitidas permanecem. `concluir: false` mantém a produção parcial; `concluir: true` verifica o acumulado e fecha a parte. Para fechar um conteúdo já salvo, envie `unidades: []` e `concluir: true` sem reenviar explicações.

Práticas novas exigem resposta que o aplicativo consiga avaliar e retorno explicativo utilizável sem conexão. As explicações existentes são reutilizadas; `explicacoes` recebe somente bases criadas ou alteradas na chamada. `salvar_explicacoes` desenvolve a base e suas fontes antes das unidades, inclusive com o mapa em rascunho.

Para desdobrar uma unidade, mantenha o identificador da primeira e inclua a segunda na posição seguinte, no mesmo lote. Retome o dado necessário e atualize a introdução e o uso de cada ideia. Confira também as práticas posteriores. O progresso continua associado às identidades já estudadas. A nova unidade começa pendente.

Na unidade substituída, omitir `fontes` conserva os vínculos e exige que as ocorrências continuem localizáveis. Uma lista explícita substitui a seleção inteira. Use `[]` para retirar todas as fontes daquela unidade. Se uma passagem mudar de unidade, atualize as duas seleções e indique o novo trecho. Em `salvar_explicacoes`, reenvie a seleção completa do capítulo, inclusive os vínculos que permanecem.

## Configuração para uso e pesquisa

Ao editar uma unidade sem indicar outro limite, o assistente pode ampliar o teto automático calculado para as ideias que ela introduzia. O cálculo preserva escolhas vigentes, valores herdados, limites explícitos e formas de explicação exigidas. Para mudar uma configuração automática deliberadamente, use `aplicar_configuracao_instrucional` com a aplicação correspondente. Se o limite continuar pertinente, distribua o ensino em mais de uma unidade.

As escolhas de configuração pertencem ao curso e aos escopos admitidos. `consultar_configuracao` e `ajustar_configuracao` trabalham com parâmetros pedagógicos, alvos editoriais e direção editorial; valores fixados e condições de pesquisa prevalecem sobre escolhas automáticas. A [resolução dos parâmetros](autoria-contextual.md#parâmetros-origem-e-persistência) distingue intenção atual, configuração aplicada e ausência de perfis pessoais.

## Perfis da conta

Não há perfis de autoria salvos na conta. As tarefas `consultar_perfis`, `salvar_perfil`, `excluir_perfil`, `prever_aplicacao_perfil`, `aplicar_perfil`, `consultar_preferencias_autoria` e `salvar_preferencias_autoria` foram retiradas do catálogo. Cada chamada que precisa de continuidade usa a referência do mandato corrente no campo `processo` ou a autonomia expressa `autonomo: true`.

## Fontes, observações e revisão

Uma fonte pode delimitar o escopo, oferecer uma tarefa de avaliação ou sustentar uma explicação. Seus vínculos registram o uso no curso. Uma observação registra algo a examinar ou corrigir e pode alcançar vários objetos; cada alvo forma uma **incidência**, com decisão própria. O [capítulo de observações](observacoes-pedagogicas.md) explica esses registros.

A [revisão do conteúdo](fluxos-prompts-e-contratos.md#observações-revisão-e-privacidade) reúne o conteúdo e as comparações entre a base anterior e a atual. A fila fornece `referenciasComparacao` por alvo; `preparar_revisao` com `comparacao` recebe a referência inteira e devolve o conteúdo literal por continuação. Salvar a correção confirma o conteúdo novo, sem aprovar automaticamente a observação.

`decidir_observacao` registra a decisão humana expressa sobre os alvos e as bases apresentados. Uma aprovação parcial mantém as demais incidências pendentes. `registrar_inspecao` registra separadamente o parecer de IA sobre a leitura realizada. `declarar_revisao` registra a inspeção humana sobre o conteúdo salvo referenciado.

### Revisão incluída na criação

Após salvar um curso ou uma parte, o assistente relê o percurso com `preparar_revisao` e `percurso: true`. Cada leitura é registrada por `registrar_inspecao` com a referência retornada. Quando a etapa seguinte pedir parecer completo, a chamada acrescenta `auditoria: true` e envia `leitura`, `confronto` e `parecer` juntos, com as seis dimensões descritas em [Revisão e correções](auditoria-de-conformidade-instrucional.md#inspeção-por-ia-sobre-o-conteúdo-salvo). A declaração humana permanece separada.

### Inspeção pedagógica

`preparar_revisao` lê o conteúdo salvo e entrega a referência do objeto e da base examinada. A leitura inclui dependências curriculares, fontes, configuração aplicada e ordem das unidades. Uma mudança relevante na base desatualiza pareceres relacionados; o estado `current` informa correspondência com a base, enquanto o resultado pode apontar pendências.

## Respostas e erros

Uma resposta de sucesso contém `result`, podendo conter `deepLink`, `links`, `nextDecision` e `context`. Uma continuação indica que há mais dados do mesmo recorte; o cliente deve recuperar as páginas necessárias antes de considerar a leitura completa.

Erros informam código, mensagem, diagnóstico limitado e `recovery` quando aplicável. Uma recusa de autorização, um conflito de versão e uma indisponibilidade têm consequências diferentes. Se uma resposta se perder depois do envio, a mudança pode já estar salva: consulte o recibo ou a mesma tentativa antes de repetir a escrita, conforme [recuperação](fluxos-prompts-e-contratos.md#confirmar-o-resultado-e-recuperar-uma-interrupção).

## Confirmação de exclusão por MCP

A exclusão de um curso exige confirmação e um resultado verificável do serviço. Se o cliente não apresentar o retorno da ferramenta, a ação permanece incerta. Conferir o recibo e o estado salvo distingue a exclusão concluída de uma tentativa interrompida.

A conferência do curso e dos arquivos usa o acesso do proprietário e conserva a confirmação original. Uma recusa explícita deve ser respeitada e não autoriza repetir a exclusão por outro pedido. A exclusão também existe no menu **Ações deste curso**, com seus controles próprios. Antes de iniciar outro pedido, é necessário resolver a incerteza sobre a tentativa anterior.

## Confirmação da criação

Em conta sem corte, `criar_curso` cria diretamente com título e objetivo. Em conta protegida, a primeira chamada apenas prepara a criação e devolve uma confirmação compacta. A criação só ocorre numa chamada seguinte, com a mesma intenção e a confirmação recebida, depois da decisão da pessoa titular; o assistente não deve confirmar por iniciativa própria.

A confirmação não contém título, objetivo, identidade do ator nem geração em claro. Ela reúne o `requestId` estável e um resumo calculado sobre a operação, a conta autenticada, a geração obtida pelo servidor, o `requestId` e a intenção. Assim, um payload antigo de `criar_curso` continua apenas preparando mesmo após o corte e com nova identidade de tentativa. Alterar o `requestId`, a intenção ou a geração invalida o valor e exige nova preparação.

`copiar_curso` obtém a geração no preparo e vincula a confirmação à geração corrente, sem expor a geração no valor devolvido. A chamada interna inclui a geração somente quando a conta tem corte. Sessão e ator nunca são aceitos nos argumentos das tarefas; o servidor os obtém da autenticação. O corte é administrado pelo serviço, fora das operações humanas de autoria.

## Autenticação e atualização

O MCP usa [OAuth 2.1](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-v2-1), que permite autorizar um cliente a acessar o serviço sem entregar a senha da conta. O servidor confere pessoa, sessão, cliente, escopo e consentimento em cada chamada. Uma recusa de acesso à operação (`not_authorized`) não pede nova conexão; o desafio OAuth fica reservado a autenticação inválida ou escopo insuficiente.

O endereço hospedado do servidor é:

`https://jrfkphuhcseqmratijjr.supabase.co/functions/v1/aralearn-authoring-mcp`

A atualização do catálogo depende do cliente externo. No ChatGPT, use **Refresh** na conexão AraLearn, revise as ferramentas correntes, abra uma conversa nova e retome um curso pelo título. Use **Reconnect** somente se a autorização estiver expirada, revogada ou vinculada à conta errada. Login no site e OAuth do MCP são sessões independentes.

## Instruções e limites do cliente

A orientação central permanece em [courseKnowledge.js](../supabase/functions/_shared/aralearn-authoring/courseKnowledge.js). Os primeiros parágrafos contêm as regras essenciais; guias por fase acrescentam apenas o contexto pertinente. A OpenAI recomenda concentrar nos primeiros 512 caracteres os detalhes mais importantes das instruções do servidor.

Os orçamentos locais controlam o volume do catálogo, e a aceitação pelo cliente é verificada com o artefato carregado e uma conversa nova. O [roteiro de aceitação](roteiro-aceitacao-humana-autoria.md#medição-e-prova-do-mcp) separa medidas mecânicas, estimativas e observação do cliente real.

Quando cliente e servidor usam descrições de campos diferentes, um argumento obrigatório pode aparecer no erro do cliente como “propriedade adicional”. Compare o catálogo servido com o importado para localizar a divergência, sem registrar dados sensíveis.

### Implantação, conferência e reversão

1. Confira a revisão de origem, o backup e o manifesto. Na atualização da 0.0.142 para a 0.0.143, `20261220225000_materialization_source_selection.sql` permite substituir os vínculos ao reorganizar uma unidade.
2. Aplique a migração e implante `aralearn-course-api` e `aralearn-authoring-mcp` da mesma revisão. Siga a [ordem de publicação](implantacao.md) para conferir os serviços, a web e o Android.
3. Atualize a conexão no cliente e confira o catálogo `13.0.0` e as 49 ferramentas MCP em uma conversa nova.
4. Em ambiente isolado, crie um curso curto, leia o percurso, registre uma inspeção, aplique uma correção autorizada e confira o resultado no Estudo pelo `deepLink`. Interrompa uma continuação e confirme a retomada sem duplicar efeitos.
5. Se for necessário reverter, suspenda a escrita afetada e restaure uma versão dos serviços e da interface compatível com o manifesto instalado. Mantenha a validação dos pareceres, a proteção contra reenvio e os dados de estudo. Revalide o acesso e a leitura antes de reabrir a escrita.

## Verificação local

```powershell
npm run test:authoring:mcp
deno test --config supabase/functions/deno.json `
  supabase/functions/tests/aralearn-authoring-mcp.test.ts
```

O comando de MCP já executa o contrato compartilhado. Essas verificações percorrem o catálogo, a resolução do alvo e a autorização. A jornada em cliente real acontece depois da publicação deliberada.

## Referências técnicas

- [Model Context Protocol](https://modelcontextprotocol.io/specification/latest)
- [OAuth 2.1](https://datatracker.ietf.org/doc/html/draft-ietf-oauth-v2-1)
- [Protected Resource Metadata, RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)
