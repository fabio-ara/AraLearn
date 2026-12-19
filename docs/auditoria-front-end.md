# Verificação da interface

Uma tela pode parecer correta e ainda salvar o dado errado, perder o foco ou oferecer
uma ação que o servidor recusará. Por isso, a verificação acompanha o percurso inteiro:
o que a pessoa faz, a resposta visível e o efeito salvo. A
[matriz técnica](matriz-conformidade-tecnica.md) indica os testes disponíveis para
cada capacidade.

## O que precisa ser demonstrado

Um percurso de uso reúne ações com uma finalidade, como abrir um curso, consultar
sua explicação e voltar à atividade. A verificação confere tanto o resultado
percebido pela pessoa quanto o que foi salvo.

Em cada percurso, registre o estado inicial, execute as ações e confirme o efeito
onde o dado é conservado. O servidor mantém a versão compartilhada do curso e
verifica as permissões; o dispositivo guarda rascunhos, posição e filas locais.
A [persistência](persistencia-relacional.md) explica essa divisão.

O curso se organiza em níveis. Dentro de uma lição, a **microssequência didática**
reúne unidades de estudo que desenvolvem um objetivo delimitado. Essa organização,
descrita no [modelo didático](modelo-didatico.md), orienta os percursos de estudo e
de autoria examinados a seguir.

A verificação usa dados sintéticos e percorre a interface atual:

1. Em **Estudo**, confira o seletor **Estudo / Perfil**, o seletor de curso, a prévia com objetivo, progresso e disponibilidade local. Abra **Perfil** e confirme que a página é reservada, não pede nem coleta dados e retorna ao mesmo estado de Estudo com **Voltar** ou Escape.
2. Abra **Ações deste curso**. Confira os itens conforme propriedade e conexão: **Compartilhar curso**, **Fontes e arquivos**, **Áudio do curso**, **Copiar curso**, **Zerar progresso** e a ação de exclusão, saída ou remoção local. Verifique confirmações, foco, Esc e retorno ao acionador.
3. Teste **Criar curso privado** com título e objetivo e confirme o estado privado e a orientação para continuar pelo assistente.
4. Percorra módulo, lição, microssequência e unidade. **Voltar** restaura a origem real, a rolagem e o foco, e **Home** abre a tela inicial. Links `#/estudo/...` abrem o objeto e a revisão indicados; endereços inválidos ou sem autorização exibem erro e retornam ao início sem escolher outro curso.
5. Na unidade, **Explicação**, **Fontes da unidade**, **Observações** e **Marcar para rever** conservam a posição e a resposta pendente. **Visualizar**, **Editar** e **Assistência por IA** atuam sobre o mesmo conteúdo. Confira edição direta com desfazer, refazer, salvar, cancelar e recuperação de resposta incerta.
6. Em **Explicação**, o proprietário usa **Editar explicação**, altera título e campos permitidos, salva ou cancela. As ferramentas de consulta ficam indisponíveis durante a edição.
7. Na lista de níveis, os cartões preservam título e rodapé enquanto apenas a descrição rola. Confira altura útil, toque encadeado e ausência de foco em descrição vazia.
8. Em **Configurações**, confira **Conta**, **Aparência**, **Sincronização e dados deste dispositivo** e **Conectar assistente**. Teste os modos automático e manual, o estado da nuvem, os conflitos e a incorporação de **Progresso sem conta**.
9. Abra um link devolvido por MCP ou Actions com as 49 ferramentas do MCP e as 28 operações de Actions. Cada tarefa recebe seu processo e mandato; não há perfis nem parâmetros manuais pessoais a conferir na interface.
10. No Android, confirme a ordem de **Voltar**: fecha diálogo ou painel, sai do Perfil, retorna no Estudo e encerra o aplicativo depois de confirmar o envio local.

A [autoria contextual](autoria-contextual.md) explica como referências, escopos e estados orientam as tarefas. O [sistema visual](sistema-visual.md) especifica a composição e suas adaptações.

## Pareceres de IA e decisão humana

Pelo assistente conectado, use `preparar_revisao` e `registrar_inspecao` para confrontar a base examinada com o parecer. Confira se o parecer apresenta atualidade, resultado, critérios e pendências. Atualidade informa se a base corresponde ao conteúdo de hoje; um parecer `current` pode ter resultado `needs_attention`. A declaração de revisão humana é registrada separadamente por `declarar_revisao`, conforme o [processo de revisão](auditoria-de-conformidade-instrucional.md).

Num curso descartável, altere a ordem ou o conteúdo de uma unidade no Estudo ou por tarefa e releia a microssequência inteira. Confira quais bases e pareceres mudaram e como o Estudo apresenta o conteúdo atual. Se uma resposta de gravação se perder, retome o mesmo pedido e compare o resultado recuperado com a situação atual. A declaração humana exige que a pessoa possa inspecionar a base a que sua decisão será vinculada.

## Revisão do percurso materializado

Leia uma microssequência inteira assumindo somente os pré-requisitos declarados.
Confira se cada etapa oferece os conhecimentos necessários à tarefa. Uma prática de
aplicação utiliza relações já ensinadas; uma tentativa exploratória pode anteceder
esse ensino, desde que o enunciado seja compreensível e a sequência desenvolva
depois o conteúdo explorado. Examine também a continuidade entre unidades,
explicação e retorno.

Procure os dois extremos: uma unidade densa que apenas enumera conceitos e uma
sequência fragmentada em telas sem progressão perceptível. Quando esses problemas
ocorrerem, registre qual relação exige dividir a unidade ou reunir os fragmentos.
A escolha e a quantidade de exemplos seguem essa necessidade. Os componentes devem
tornar observável a relação pertinente à tarefa.

## Tamanhos e temas

Use 360, 390 e 430 pixels como larguras de telefone e uma largura de computador
representativa. Em cada tamanho, observe:

- área segura e controles alcançáveis;
- ausência de rolagem horizontal global;
- alinhamento da coluna e dos controles;
- textos extensos sem truncamento de sentido;
- foco depois de abrir, fechar, voltar e falhar;
- geometria estável ao trocar modo, selecionar, validar ou editar;
- folhas sobrepostas e diálogos com dimensões estáveis e conteúdo variável rolando internamente;
- menus e sobreposições fechando por ação explícita, clique externo e `Esc`;
- temas claro e escuro quando a superfície os oferece;
- console sem erro relacionado ao percurso.

**Estudo** permanece a referência visual. Em telas largas, a interface conserva a
mesma organização de navegação e mantém o conteúdo na coluna principal. O
[sistema visual](sistema-visual.md) especifica a composição e suas adaptações.

## Dados e autorização

Use somente identidades e sessões de teste autorizadas. Confira se a interface
oferece manutenção e edição a quem possui as permissões correspondentes. Verifique
também a recusa do servidor quando uma identidade sem permissão envia esses pedidos
diretamente. A [segurança em nível de
linha](supabase.md#postgresql-esquemas-e-autorização) verifica o acesso aos registros
do banco. A comparação de revisões e a validação da operação completam a proteção
das gravações.

Para ações destrutivas, crie dados descartáveis e confira o alvo no diálogo. As ações
**Excluir este curso**, **Sair deste curso**, **Remover dados deste dispositivo**,
**Sair** e **Excluir conta** têm efeitos próprios. Verifique cada uma conforme o
[guia de uso](uso-do-app.md), incluindo o que deve ser removido e o que deve permanecer.

## Automação e Chrome

Os testes de execução exercitam contratos e estados de erro.
[Playwright](https://playwright.dev/docs/intro), ferramenta que controla o navegador
automaticamente, repete interações e tamanhos de tela de forma previsível. Uma rodada
manual no Chrome complementa essa verificação ao observar a aplicação publicada,
com sessão autenticada, foco, console e comportamento real das sobreposições.

Execute as verificações da área alterada e a preparação da candidata:

```bash
npm run validate:candidate -- --base origin/main --plan
npm run validate:candidate -- --base origin/main
```

O primeiro comando mostra as verificações selecionadas; o segundo executa essa
seleção. Mudanças de comportamento precisam dos testes e percursos correspondentes.
A validação final e a publicação seguem o [guia do
desenvolvedor](guia-desenvolvedor.md#testes-e-integração) e o procedimento de
[implantação](implantacao.md).

Uma falha pertinente impede considerar a revisão aprovada. Corrija a causa, repita o
menor recorte afetado e então retome o conjunto de verificações exigido para a mudança.

## Limite da evidência

Apresentar o conteúdo, salvar os dados e responder corretamente às ações são
propriedades técnicas verificáveis. Avaliar a compreensão, a acessibilidade vivida
e os efeitos sobre a aprendizagem exige participantes, tarefas, instrumentos e
análise adequados; consulte o [protocolo de avaliação do
artefato](protocolo-avaliacao-artefato.md).
