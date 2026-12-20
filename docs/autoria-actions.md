# Autoria por Actions

O canal **Actions** permite que um aplicativo de conversa chame operações do AraLearn a partir de uma descrição **OpenAPI**. OpenAPI é um formato padronizado para documentar pedidos e respostas de uma interface de programação. O documento importável está em [`downloads/aralearn-chatgpt-action-openapi.yaml`](downloads/aralearn-chatgpt-action-openapi.yaml).

As operações expõem as mesmas **49 tarefas** do catálogo compartilhado com o [MCP](autoria-mcp.md#tarefas-disponíveis), na versão **12.1.0**, com o mesmo conteúdo salvo e as mesmas regras de autorização. A pessoa autoriza o assistente, que executa as tarefas permitidas; a edição direta de unidades e da explicação permanece disponível no **Estudo** para o proprietário.

Para configurar a conexão no ChatGPT, siga o [manual ilustrado](chatgpt.md#actions-em-um-gpt-personalizado), que reúne a importação do arquivo, a autorização da conta e o teste de leitura.

## Operações

O catálogo tem **28 operações HTTP**: 24 operações diretas e quatro grupos contextuais. Uma operação direta usa o nome da própria tarefa; um grupo recebe `tarefa` e `argumentos` e escolhe uma das tarefas indicadas. O schema usa `oneOf` para vincular cada tarefa aos seus campos e limites.

| Operação agrupada | Tarefas disponíveis |
| --- | --- |
| `acesso_do_curso` | `consultar_acesso`, `definir_visibilidade`, `alterar_acesso`, `definir_acesso_arquivos`, `definir_politica_revisao` |
| `estrutura_curricular` | `alterar_curso`, `excluir_curso`, `salvar_ramo_curricular`, `mover_ramo_curricular`, `duplicar_ramo_curricular`, `remover_ramo_curricular`, `reordenar_unidades` |
| `desenho_instrucional` | `consultar_repertorio_instrucional`, `manter_unidade_analise`, `manter_requisito_evidencia`, `vincular_repertorio_instrucional`, `registrar_aplicacoes_instrucionais`, `aplicar_configuracao_instrucional`, `ajustar_orientacao`, `ajustar_componentes` |
| `observacoes_autorais` | `consultar_observacoes`, `registrar_observacao`, `editar_observacao`, `registrar_inspecao`, `decidir_observacao` |

As outras **24 tarefas** são operações diretas: `copiar_curso`, `comparar_cursos`, `exportar_autoria`, `retomar_curso`, `consultar_planejamento`, `preparar_materializacao`, `consultar_configuracao`, `preparar_revisao`, `consultar_fontes`, `consultar_componentes`, `consultar_audios`, `criar_curso`, `aprovar_mapa_curricular`, `salvar_mapa_curricular`, `salvar_parte`, `materializar_parte`, `ajustar_configuracao`, `salvar_explicacoes`, `aplicar_correcoes`, `retomar_correcao`, `declarar_revisao`, `manter_fonte`, `incorporar_pdf_como_fonte` e `guardar_audio`.

Uma chamada agrupada tem esta forma:

```json
{
  "tarefa": "consultar_acesso",
  "argumentos": { "curso": "Redes para iniciantes" }
}
`

As tarefas de recebimento de arquivo, `incorporar_pdf_como_fonte` e `guardar_audio`, são operações diretas e mantêm `openaiFileIdRefs` na raiz do pedido. As operações de perfis e preferências pessoais de autoria foram retiradas. Cada tarefa recebe seu processo e seu mandato no próprio pedido; não há perfil reutilizável nem parâmetro manual pessoal salvo na conta.

## Referências humanas

As tarefas localizam cursos por título e objetos por título, posição ou referência de uma leitura anterior. Uma referência é **opaca** quando precisa ser devolvida exatamente como foi recebida. Ela identifica uma versão ou uma tentativa, e o servidor confere novamente os direitos antes de agir. Títulos ambíguos exigem uma indicação mais precisa.

Os [fluxos comuns](fluxos-prompts-e-contratos.md) explicam como a intenção da pessoa se relaciona com a tarefa escolhida. A [estrutura por referência](estrutura-curricular-por-referencia.md) detalha movimentação, cópia e remoção de ramos.

## Planejamento e produção

O planejamento define a organização curricular. Uma **microssequência** reúne unidades que desenvolvem um objetivo delimitado, e a **explicação** desenvolve o assunto e suas fontes. A explicação pode ser produzida antes das unidades, mesmo com o mapa em rascunho. `salvar_explicacoes` conserva as unidades existentes; `materializar_parte` reutiliza as bases salvas e recebe somente aquelas que também serão criadas ou alteradas.

Para mapas extensos ainda sem módulos, `salvar_mapa_curricular` aceita público, pré-requisitos, escopo completo e `modulos: []`. A construção continua com `salvar_ramo_curricular`, no grupo `estrutura_curricular`, preservando o texto de cada ramo. O [fluxo de construção do mapa](fluxos-prompts-e-contratos.md#mapa-curricular-e-bases-explicativas) explica a sequência e a proteção do planejamento já salvo.

Aprovar o mapa, autorizar a produção e declarar revisão são decisões diferentes. `aprovar_mapa_curricular` recebe a referência da versão completa inspecionada. O campo `processo` conserva a referência do mandato vigente nas tarefas de retomada e produção; `autonomo: true` autoriza expressamente a produção com o mapa em rascunho para aquele curso. Os dois campos não se combinam.

Na conversa com o GPT conectado, a pessoa pode discutir uma explicação salva. O assistente consulta o objeto, apresenta a proposta e aplica a alteração autorizada. Depois da gravação, o link `#/estudo/...` permite inspecionar o resultado no aplicativo.

## Materialização e parâmetros

Antes de salvar unidades, é preciso relacionar o conteúdo da explicação ao que o percurso deverá ensinar e praticar. A **reconciliação** identifica a função de cada componente ou passagem; o **repertório** registra conhecimentos acompanhados e requisitos de evidência. O [fluxo de produção](fluxos-prompts-e-contratos.md#produção-incremental-por-partes) desenvolve essas relações.

A gravação coordenada das unidades e de seus registros é chamada de **materialização**. `preparar_materializacao` recebe em `unidades` as propostas usadas na escrita e confere estrutura, base reconciliada, repertório, requisitos, apresentação, fontes, prática e cobertura. Para gravar diretamente, use `materializar_parte` com `revisaoDoCurso` e as unidades; para conferir a projeção, use o preparo opcional e repita o candidato com a `preparationReference` exata. O estado `ready` indica prontidão estrutural; `blocked` lista as causas.

Uma **parte** agrupa microssequências para coordenar a produção, preservando a hierarquia curricular. `materializar_parte` recebe o foco de uma única microssequência e resolve a parte no servidor. Identificadores, versões e posições finais podem ser omitidos e são derivados pela operação. `unidade` identifica uma existente a substituir; unidades omitidas permanecem. `concluir: false` conserva a produção parcial. Para fechar uma produção já salva, envie `unidades: []`, `concluir: true` e o foco da microssequência, sem reenviar explicações.

Práticas novas exigem resposta avaliável pelo aplicativo e retorno explicativo utilizável sem conexão. Uma escolha automática exige valor contextual e justificativa antes da produção; valores fixados e condições de pesquisa prevalecem. A **configuração aplicada** registra as escolhas daquela produção e permanece distinta da intenção para trabalhos futuros. Os [campos de configuração](aralearn-contract.md#campos-de-configuração-nos-canais) detalham valores e alcances.

## Processo por tarefa

Cada chamada que inicia ou retoma produção pode levar `processo`, referência do mandato corrente, ou `autonomo: true`. O mandato é calculado a partir da conta, do curso e das condições atuais; ele não cria um perfil nem altera preferências pessoais. A configuração pedagógica continua pertencendo ao curso e aos seus objetos. O [processo por tarefa](parametros-de-autoria.md#resolução-com-curso-e-mandato) descreve essa fronteira.

## Criação e cópia protegidas

Em conta protegida, `criar_curso` prepara a intenção e só cria na chamada seguinte, com a confirmação devolvida e depois da decisão da pessoa titular. A confirmação é compacta, não expõe título, objetivo, ator ou geração e vincula a operação, a conta autenticada, a geração corrente do servidor, o `requestId` estável e a intenção. `copiar_curso` obtém a geração no preparo e confere o vínculo da confirmação com a geração corrente antes de copiar, sem expor a geração no valor devolvido. Payload antigo com título e objetivo não cria automaticamente após o corte. As duas operações seguem as mesmas regras no [MCP](autoria-mcp.md#confirmação-da-criação).

## Observações, revisão e acesso

Uma observação pode reunir vários alvos, cada um com sua base e seu estado. Salvar uma correção torna o conteúdo novo vigente. A observação permanece pendente até `decidir_observacao` registrar a decisão humana sobre os alvos apresentados: aceitar o resultado ou encerrar a questão sem alteração. Uma decisão parcial conserva os demais alvos.

A criação inclui a [segunda leitura do percurso salvo](autoria-mcp.md#revisão-incluída-na-criação). Use `preparar_revisao` com `percurso: true` e registre primeiro cada leitura pelo grupo `observacoes_autorais`, tarefa `registrar_inspecao`. Quando indicado, acrescente `auditoria: true` e envie `confronto` e `parecer` juntos na mesma chamada.

`registrar_inspecao` guarda o parecer de IA sobre a base lida. `declarar_revisao` registra ou retira a declaração humana expressa sobre o conteúdo salvo referenciado. As duas decisões são separadas.

O grupo `acesso_do_curso` reúne a consulta e as alterações de visibilidade, concessões, arquivos e política de revisão. `definir_visibilidade` publica o curso com os arquivos disponíveis por padrão e preserva restrições explícitas; `alterar_acesso` exige o identificador exato e escolha expressa sobre cópia; `definir_acesso_arquivos` altera a política de uma fonte; `definir_politica_revisao` escolhe entre conteúdo completo salvo e somente conteúdo revisado.

## Resultado comum

As operações devolvem `result`, com o resultado, e podem incluir `deepLink`, `links`, `nextDecision` e `context`. A resposta estruturada conserva os dados necessários ao cliente; a conversa pode apresentar o resultado e o caminho de inspeção sem reproduzir controles internos.

Cada entrada de `links` contém `relation`, `target`, `label`, `url` e, quando disponível, `revision`; o primeiro endereço corresponde ao `deepLink` e aponta para uma rota `#/estudo/...`. A continuação indica que há mais dados do mesmo recorte. O [contrato de continuação](aralearn-contract.md#continuação-e-reconstrução-do-conteúdo) explica como percorrer e reconstruir o texto literal.

Erros informam código, mensagem, diagnóstico limitado e `recovery`, com dados para retomada. Se uma resposta se perder depois do envio, a mudança pode já estar salva; a [recuperação da tentativa](fluxos-prompts-e-contratos.md#confirmar-o-resultado-e-recuperar-uma-interrupção) usa o conteúdo e o recibo originais antes de decidir se há algo a repetir.

## OAuth

A conexão usa [OAuth 2.0](https://www.rfc-editor.org/rfc/rfc6749) com código de autorização. A pessoa autoriza o cliente, que recebe um token de acesso sem receber a senha da conta. O servidor verifica o token e seu escopo em cada chamada.

Uma operação de escrita recebe uma indicação para que o cliente peça confirmação, chamada de marca consequencial. Uma operação direta de leitura recebe `x-openai-isConsequential: false`. Um grupo que inclui qualquer escrita é consequencial para todas as suas chamadas; os quatro grupos correntes incluem escrita. Em Actions, `x-openai-isConsequential: true` exige confirmação antes da execução.

Depois de trocar o contrato, substitua integralmente o OpenAPI no editor e salve o GPT. Importar o schema e renovar o login OAuth são etapas separadas.

## Arquivos da conversa

`incorporar_pdf_como_fonte` recebe um documento PDF; `guardar_audio` recebe WAV PCM ou MP3 já existente. Cada tarefa aceita um arquivo de até 20 MiB, isto é, 20 × 1.048.576 bytes. O ChatGPT preenche `openaiFileIdRefs` com o descritor temporário da conversa. O servidor confere origem, prazo, tipo e conteúdo, bloqueia redirecionamentos e descarta a URL transitória.

O documento é guardado quando existe a intenção de mantê-lo como fonte; uma leitura pontual conserva o arquivo fora do curso. Áudio pertence à biblioteca do curso e é guardado separadamente dos vínculos de fontes e dos serviços de síntese ou transcrição. `consultar_audios` recupera referências lógicas para uma conversa posterior.

Publicar, compartilhar ou materializar conteúdo novo com áudio exige faixa de arquivo ativa, com tipo, tamanho e hash conferidos e acesso compatível. A voz nativa serve ao ensaio no dispositivo; para essas operações, é necessário incorporar uma gravação.

## Limites verificados e orçamentos locais

Fontes oficiais consultadas em 5 de outubro de 2026:

| Item | Regra publicada |
| --- | --- |
| descrição e resumo de cada operação | até 300 caracteres em cada campo |
| descrição de parâmetro | até 700 caracteres |
| pedido e resposta de cada chamada | cada corpo com menos de 100.000 caracteres |
| duração de ida e volta | até 45 segundos |
| transporte | conexão criptografada com TLS 1.2 ou superior, porta 443 e certificado público válido |

Essas regras vêm de [Produção em Actions](https://developers.openai.com/api/docs/actions/production). O contrato importável oferece **28 operações**: 24 diretas e quatro grupos que preservam as 49 tarefas do catálogo. A aceitação do arquivo pelo editor, a publicação do assistente e a execução contra o serviço são verificações distintas.

O gerador mede o tamanho em unidades UTF-16, a contagem usada por `String.length` em JavaScript, e mantém tetos locais de regressão definidos em [buildChatGptActionOpenApi.mjs](../scripts/buildChatGptActionOpenApi.mjs). Esses tetos não são limites da especificação ou do importador. O limite publicado de 100.000 caracteres vale por corpo de chamada, cujo orçamento próprio segue em 99.999 unidades UTF-16. Definições compartilhadas evitam repetir schemas, preservando restrições e exemplos de cada tarefa.

## Gerar e validar o OpenAPI

```powershell
npm run actions:openapi
npm run actions:openapi:check
npm run test:authoring:actions
```

O gerador projeta o catálogo compartilhado com o [mapeamento de transporte de Actions](../supabase/functions/_shared/aralearn-authoring/courseActionBindings.js). A validação confere se as 49 tarefas continuam representadas pelas 24 operações diretas e pelos quatro grupos. Também percorre vínculos entre tarefas e argumentos, limites, autorização, confirmação e resposta. Referências de arquivos permanecem nas duas operações diretas de recebimento de anexos.

## Importar no ChatGPT

1. Gere e confira o arquivo.
2. Abra a configuração de Actions do GPT.
3. Substitua integralmente o OpenAPI anterior pelo arquivo corrente.
4. Confira as 28 operações, incluindo os quatro grupos que preservam as tarefas agrupadas, e salve a Action.
5. Crie uma conversa nova e conclua ou renove o OAuth quando necessário.
6. Comece retomando ou criando o curso.
7. Execute uma jornada completa antes de considerar o contrato publicado.

A reimportação é necessária quando o documento OpenAPI muda. Quando o contrato mudar no repositório, reimporte a versão completa no cliente.

## Referências técnicas

- [OpenAI: descrições e metadados das ferramentas](https://developers.openai.com/plugins/guides/optimize-metadata)
- [OpenAI: referência de apps e indicações para o cliente](https://developers.openai.com/plugins/reference)
- [OAuth 2.0](https://www.rfc-editor.org/rfc/rfc6749)
