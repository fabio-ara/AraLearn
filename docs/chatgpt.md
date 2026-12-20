# Conectar o ChatGPT ao AraLearn

Este manual mostra como autorizar o ChatGPT a consultar e trabalhar nos seus cursos do AraLearn. Você configura a conexão uma vez e depois conversa normalmente sobre o curso. O conteúdo fica no AraLearn e pode ser retomado por outra aplicação compatível; o ChatGPT é uma das integrações possíveis.

O **Model Context Protocol (MCP)** é o padrão usado para conectar o aplicativo de conversa às ferramentas do AraLearn. A conexão usa **OAuth**: você entra no AraLearn e autoriza o acesso sem entregar a senha da conta ao ChatGPT.

## Antes de começar

Abra o [AraLearn](https://fabio-ara.github.io/AraLearn/) e o [ChatGPT](https://chatgpt.com/) em duas abas do navegador. Use no AraLearn a conta cujos cursos deseja acessar. As contas dos dois serviços são independentes e podem usar endereços de e-mail diferentes.

A criação de uma conexão personalizada depende das permissões da conta e do
ambiente de trabalho da organização, chamado de *workspace* no ChatGPT. As
referências oficiais foram consultadas em 5 de outubro de 2026: a OpenAI
apresenta o cadastro em Plugins e a conferência das ferramentas no
[guia de conexão e teste](https://developers.openai.com/plugins/deploy/connect-chatgpt).

O AraLearn publica 49 ferramentas de autoria pelo MCP. As capturas ilustram os
controles registrados na preparação do guia; idioma, posição e disponibilidade
podem mudar no ChatGPT. Use os nomes e a finalidade dos campos para reconhecer
a conexão na sua interface.

## MCP na conversa normal

### 1. Copiar o endereço no AraLearn

No AraLearn, abra **Configurações → Conectar assistente** e escolha **Copiar endereço**. Se o navegador não permitir a cópia automática, selecione o campo **Endereço MCP** e copie manualmente. Esse endereço identifica o serviço; a autorização da sua conta será feita em outra etapa.

![Painel Conectar assistente do AraLearn com Endereço MCP e Copiar endereço](screenshots/chatgpt/aralearn-conectar-assistente.png)

Na instalação pública, o endereço é:

```text
https://jrfkphuhcseqmratijjr.supabase.co/functions/v1/aralearn-authoring-mcp
```

Se estiver usando outra instalação do AraLearn, prefira o endereço mostrado nela.

### 2. Habilitar a criação da conexão no ChatGPT

Abra [Plugins](https://chatgpt.com/plugins) e use o botão **+** para criar uma conexão MCP personalizada. Conforme a interface, o controle pode aparecer como **Create custom MCP server**, **Criar**, **Novo plugin** ou **Criar app**. Se for necessário habilitar o modo desenvolvedor, abra **Configurações → Segurança e login → Modo desenvolvedor**. O [guia de conexão](https://developers.openai.com/plugins/deploy/connect-chatgpt) descreve o cadastro; o [exemplo de configuração MCP](https://developers.openai.com/plugins/build/app-quickstart) apresenta também o percurso pelo modo desenvolvedor.

![Seção Modo desenvolvedor do ChatGPT, com o recurso habilitado](screenshots/chatgpt/mcp-modo-desenvolvedor.png)

### 3. Preencher o formulário

Preencha os campos assim:

| Campo | O que escolher ou inserir |
| --- | --- |
| **Nome** | `AraLearn` |
| **Descrição**, se oferecida | `Criação e estudo de cursos no AraLearn, com autorização da sua conta.` |
| **Conexão** | **URL do servidor** |
| **URL do servidor** | O endereço copiado do AraLearn |
| **Autenticação** | **OAuth** |

O ícone é opcional. Mantenha **OAuth** para acessar os cursos da sua conta.

![Formulário Novo plugin preenchido com AraLearn, URL do servidor e autenticação OAuth](screenshots/chatgpt/mcp-formulario.png)

### 4. Conferir as opções avançadas

Se o formulário oferecer **Configurações avançadas de OAuth**, abra o painel e aguarde o preenchimento automático. Para o AraLearn, use:

| Opção | Configuração |
| --- | --- |
| **Registro Dinâmico de Cliente (DCR)** | Selecionado |
| Escopo padrão **offline_access** | Marcado |
| **Escopos básicos** | Vazio |
| **OIDC habilitado** | Desmarcado |

Mantenha os endereços de autorização e token encontrados automaticamente. O registro dinâmico prepara a identificação da aplicação cliente durante a conexão. Nesse caminho, o ChatGPT obtém os dados necessários, dispensando o preenchimento manual de ID ou segredo de cliente.

![Configurações avançadas com Registro Dinâmico de Cliente e escopo offline_access selecionados](screenshots/chatgpt/mcp-dcr-escopos.png)

Role o painel até **Suporte a OpenID** e confira o controle **OIDC habilitado**. Ele pode vir marcado automaticamente; desmarque-o para esta conexão.

![Seção Suporte a OpenID com OIDC habilitado desmarcado](screenshots/chatgpt/mcp-oidc.png)

Leia o aviso sobre conectar um servidor personalizado. Se concordar, marque a confirmação correspondente e clique em **Criar**, ou **Create as a plugin** na interface que apresenta esse rótulo.

### 5. Autorizar sua conta AraLearn

Na janela **Adicionar AraLearn ao ChatGPT**, escolha **Entrar com AraLearn**. A página do AraLearn solicitará login se necessário. Confira a conta e as permissões exibidas e escolha **Autorizar conexão**. Se a conta estiver errada, ajuste o login antes de autorizar.

Ao concluir, volte ao ChatGPT. Entrar no site identifica a conta; o consentimento permite à conexão agir em seu nome.

### 6. Conferir as ferramentas e selecionar o AraLearn

Abra os detalhes do AraLearn nas configurações de plugins ou apps. A conexão deve mostrar as ferramentas disponíveis. Se aparecer uma lista vazia, clique em **Atualizar** e aguarde. Esse controle relê o catálogo na conexão existente.

Se a página do plugin oferecer **Testar no chat**, abra a conversa por esse
botão e confira se AraLearn está selecionado. A
[documentação de plugins](https://developers.openai.com/plugins/quickstart)
apresenta seu uso no ChatGPT Work; a consulta de leitura abaixo permite
conferir a conexão na experiência disponível na sua conta.

![Página do plugin AraLearn com o botão Testar no chat](screenshots/chatgpt/mcp-testar-chat.png)

Você também pode abrir uma conversa nova e selecionar AraLearn digitando `@` na caixa de mensagem. Na interface que oferece a seleção pelo botão **+**, abra esse menu e escolha a conexão; selecione **Modo desenvolvedor** quando necessário. Confira a identificação do AraLearn junto da mensagem antes de enviar o teste.

Envie o [teste de leitura](#testar-sem-criar-um-curso) ao final deste manual.

## Testar sem criar um curso

Faça este teste em uma conversa normal com o AraLearn selecionado como conexão MCP.

> Consulte os componentes didáticos disponíveis no AraLearn, sem criar, editar ou excluir cursos. Informe se a consulta funcionou.

Confira se aparece uma chamada à ferramenta do AraLearn, como **Consultar componentes**, e abra seus detalhes para ver o retorno. A confirmação da conexão depende desse retorno, que contém os dados recebidos da ferramenta.

![Consulta real pelo MCP, com o cartão Consultar componentes, pedido, resposta e confirmação da consulta](screenshots/chatgpt/mcp-consulta.png)

Essa consulta utiliza o catálogo de componentes e confirma a leitura pela conexão. A produção de conteúdo começa depois, conforme o [guia de autoria por conversa](criar-cursos-pelo-chat.md).

## Retomar ou corrigir a configuração

| O que aparece | O que fazer |
| --- | --- |
| A opção de criar conexão MCP não aparece | Confira as permissões da conta e do workspace e o modo desenvolvedor, quando aplicável. Consulte o guia oficial indicado no início do manual. |
| A conexão MCP existe, mas não há ferramentas | Use **Atualizar** nos detalhes do AraLearn e abra uma conversa nova. |
| A conversa responde sem chamar o AraLearn | Confira se a conexão AraLearn está selecionada na conversa. |
| O contrato das ferramentas foi atualizado | Use **Atualizar** nos detalhes da conexão e abra uma conversa nova. |
| A autoria retorna `human_read_context_changed` | O contexto mudou ou os argumentos da continuação diferem dos iniciais. Leia o diagnóstico, recupere o recorte com os mesmos filtros e reinicie a leitura quando a revisão tiver mudado. |

Renove o login quando a autorização tiver expirado, sido revogada ou estiver ligada à conta errada. A atualização das ferramentas e a autorização da conta são etapas diferentes.

As referências de [MCP](autoria-mcp.md) detalham as ferramentas. Para usar outro aplicativo de conversa, comece pelo [guia geral de conexão](conectar-assistente.md).
