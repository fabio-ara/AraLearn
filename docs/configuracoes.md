# Configurações do aplicativo

Abra **Configurações** pelo botão de conta no cabeçalho de **Estudo**. O painel reúne as escolhas da conta e as que valem somente no dispositivo atual. **Voltar** ou Escape fecha primeiro o grupo aberto; ao sair do último grupo, devolve o foco ao contexto anterior.

| Grupo | Para que serve | Onde a escolha vale |
| --- | --- | --- |
| **Conta** | Alterar identificador público e foto, sair ou excluir a conta | Conta da pessoa, conforme a ação |
| **Aparência** | Escolher tema do sistema, claro ou escuro | Dispositivo atual |
| **Sincronização e dados deste dispositivo** | Escolher quando enviar e consultar mudanças, reunir progresso sem conta ou remover dados locais | Dispositivo atual |
| **Conectar assistente** | Preparar a conexão MCP ou Actions e autorizar a conta no aplicativo de conversa escolhido | Conexão autorizada com a conta AraLearn |

Sem conta, os mesmos grupos mostram o que está disponível. **Aparência** permite alterar o tema, e **Sincronização e dados deste dispositivo** permite cuidar do progresso local, incluindo remover somente os dados de visitante. **Conta**, **Conectar assistente** e **Manutenção** exigem uma conta autenticada; **Manutenção** aparece apenas para quem tem papel administrativo autorizado.

A entrada principal do aplicativo não tem mais uma área separada de Autoria. **Estudo** apresenta os cursos próprios, compartilhados e públicos. O seletor **Perfil** abre um espaço reservado, sem coleta de dados: a pessoa pode estudar sem preencher um perfil. O identificador público e a foto opcional usados para compartilhar cursos continuam em **Configurações → Conta**.

## Conta e identificação

Em **Conta**, o identificador público permite que outra pessoa encontre a conta para conceder acesso. A foto é opcional e pode ser removida. As regras de formato, limites, recuperação de uma gravação incerta e exclusão estão em [Uso do aplicativo](uso-do-app.md#alterar-perfil-e-aparência).

As ações de saída e de dados locais ficam na mesma área. Elas têm efeitos distintos sobre a sessão, as cópias locais e os dados de outras contas; consulte [Sair](uso-do-app.md#sair) e [Excluir a conta](uso-do-app.md#excluir-a-conta).

## Aparência

O tema pode acompanhar o sistema ou ser fixado em claro ou escuro. A escolha vale para este dispositivo e é aplicada antes de a interface ser desenhada. A [descrição do sistema visual](sistema-visual.md) apresenta os tokens de cor e os critérios de contraste.

## Sincronização e dados do dispositivo

Em **Sincronização**, escolha **Automática** ou **Manual** para o estudo neste dispositivo. No modo automático, o aplicativo procura enviar progresso, marcas e observações pendentes e consultar atualizações quando há conexão. No manual, essas trocas de estudo aguardam o acionamento da nuvem. Salvar uma edição direta, abrir fontes ou áudio e enviar uma observação continuam sendo ações explícitas nos dois modos.

O indicador de nuvem no cabeçalho comunica o estado: sincronizado, pendente, enviando, sem conexão, com falha ou exigindo uma decisão. Em um conflito, a pessoa escolhe como resolver antes de atualizar. As regras completas estão em [Uso do aplicativo](uso-do-app.md#trabalhar-sem-conexão) e no [guia do estudante](guia-estudante.md#escolher-quando-sincronizar).

Em **Progresso sem conta**, o aplicativo mostra os cursos com conclusões e marcas **Rever** guardados no dispositivo. Escolha quais acrescentar à conta atual. A incorporação conserva o progresso existente na conta e a posição de leitura; no modo manual, o resultado aguarda a próxima sincronização solicitada.

## Conectar assistente

**Conectar assistente** apresenta os dois canais disponíveis:

- **Model Context Protocol (MCP)** publica 49 ferramentas para clientes compatíveis e usa OAuth. O endereço pode ser copiado antes do login.
- **Actions/OpenAPI** publica as mesmas 49 tarefas em 28 operações, com autenticação OAuth própria e um documento OpenAPI importável.

Cada tarefa trabalha com o processo e o mandato correntes do curso. Não há perfis nem parâmetros manuais pessoais salvos na conta para aplicar a cursos. O [guia de conexão](conectar-assistente.md), o [manual do ChatGPT](chatgpt.md) e as referências de [MCP](autoria-mcp.md) e [Actions](autoria-actions.md) detalham a configuração.

## Manutenção

Quem tem papel administrativo autorizado encontra o grupo **Manutenção**. Ele reúne o estado da retenção, o inventário de arquivos e registros e as ações delimitadas de manutenção. Cada operação é verificada novamente pelo servidor antes de executar qualquer remoção.

## Verificação técnica

O teste de [Configurações no navegador](../tests/e2e/common-settings.spec.js) examina a abertura do painel, o retorno ao contexto, a preservação de rascunhos e a recuperação de gravações. As verificações de autenticação, sincronização, rotas de estudo e integração pelos canais têm escopos próprios, reunidos no [guia de desenvolvimento](guia-desenvolvedor.md).
