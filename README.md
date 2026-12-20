# AraLearn

O AraLearn é uma plataforma para estudo e criação de cursos com apoio de inteligência artificial (IA) generativa. A pessoa pode começar um curso privado no aplicativo ou conduzir a produção em uma conversa conectada e depois estudar o resultado no mesmo lugar.

O conteúdo é organizado em explicações, fontes e práticas. O aplicativo funciona no navegador, pode ser instalado e também é distribuído como aplicativo Android. O conteúdo já carregado permite continuar o estudo sem conexão; documentos, áudios e consultas externas mantêm suas próprias condições de acesso.

[Abrir o AraLearn](https://fabio-ara.github.io/AraLearn/) · [Conhecer a origem do projeto](docs/origens-do-aralearn.md)

Para começar pelo aplicativo, abra **Estudo**, use o botão **Criar curso privado** ou escolha um curso disponível. Para produzir com um assistente externo, veja [como conectar seu assistente](docs/conectar-assistente.md) e abra **Configurações → Conectar assistente**.

## Como o conteúdo é organizado

O percurso vai do curso completo às unidades de estudo apresentadas na tela. Entre esses níveis, cada **microssequência didática** organiza um avanço conceitual delimitado. A **explicação** desenvolve o assunto da microssequência e o relaciona às fontes, enquanto as unidades combinam conteúdo, representações e atividades com retorno explicativo.

Cada forma de apresentação cumpre uma função. Uma tabela ajuda a comparar informações, um fluxograma acompanha um processo e um áudio oferece outra forma de acesso ao conteúdo. A escolha acompanha o que a pessoa precisa compreender ou realizar na tarefa.

A explicação pode combinar texto, representações visuais e áudio e permanece acessível durante o estudo. O [modelo didático](docs/modelo-didatico.md) apresenta os fundamentos dessa organização.

## Estudo e autoria

**Estudo** é a área principal do aplicativo. Nela, a pessoa escolhe um curso, abre o percurso, responde às práticas, marca unidades para **Rever**, registra observações e retoma o ponto em que parou. O menu **Ações deste curso** reúne compartilhamento, fontes e arquivos, áudio do curso, cópia quando permitida, reinício de progresso e as ações de ciclo de vida do curso.

O seletor de área também apresenta **Perfil**. Esse espaço está reservado e ainda não coleta dados: a pessoa pode estudar sem preenchê-lo. O identificador público e a foto opcional usados no compartilhamento continuam em **Configurações → Conta**.

Quem é proprietário pode editar diretamente os textos de uma unidade ou da explicação durante o estudo, com as opções **Visualizar**, **Editar** e **Assistência por IA**. A edição de unidade permite desfazer, refazer, salvar ou cancelar, e preserva os vínculos e as validações do componente. Na explicação, **Editar explicação** altera o título e os campos textuais disponíveis. Também é possível ajustar títulos, objetivos e a ordem dos níveis pela edição estrutural.

A sincronização do estudo pode ser automática ou manual, conforme a escolha em **Configurações → Sincronização e dados deste dispositivo**. Em qualquer modo, salvar uma edição e enviar uma observação são ações explícitas. O [guia do estudante](docs/guia-estudante.md) acompanha o percurso de estudo, e o [guia da pessoa autora](docs/guia-professor-autor.md) apresenta criação, edição e revisão.

## Autoria com inteligência artificial

A produção pode ocorrer em uma conversa conectada. O assistente consulta o estado salvo, propõe mudanças e executa as tarefas autorizadas. Cada trabalho usa o processo e o mandato da tarefa corrente, derivados do curso e de suas condições atuais. O AraLearn não conserva perfis pessoais reutilizáveis nem parâmetros manuais pessoais de autoria.

O **Model Context Protocol (MCP)** publica 49 ferramentas. **Actions** usa uma descrição **OpenAPI** que reúne as mesmas 49 tarefas em 28 operações: 24 diretas e quatro grupos de transporte. Os dois canais compartilham validação, autorização e recuperação no servidor. A [Autoria pelo MCP](docs/autoria-mcp.md), [Autoria por Actions](docs/autoria-actions.md) e [Criar e revisar cursos por conversa](docs/criar-cursos-pelo-chat.md) apresentam os percursos.

Para usar o ChatGPT, siga o [manual ilustrado de conexão](docs/chatgpt.md). O [guia de conexão](docs/conectar-assistente.md) resume a escolha entre MCP e Actions.

## Pesquisa em design instrucional

O AraLearn também é um artefato de pesquisa em design instrucional e tecnologia educacional. Nele, é possível investigar como uma decisão de autoria se traduz no material: que explicação oferecer, como representar uma relação e que prática propor. Registros de desenho e conteúdo permitem inspecionar e comparar os materiais produzidos.

A [visão do produto](docs/visao-do-produto.md) desenvolve essas relações. A [revisão de literatura](docs/revisao-de-literatura.md) fundamenta as escolhas e as hipóteses, e o [guia de investigação](docs/guia-pesquisador.md) orienta sua avaliação. Estudos com pessoas examinam os efeitos sobre aprendizagem e uso.

## Documentação

Para começar:

- [Visão do produto](docs/visao-do-produto.md) — problema tratado, público e decisões centrais;
- [Guia do estudante](docs/guia-estudante.md) — estudo, retomada, revisão e observações;
- [Guia da pessoa autora](docs/guia-professor-autor.md) — criação, edição direta e revisão de cursos;
- [Capacidades e limites atuais](docs/estado-atual-e-roadmap.md) — funções disponíveis e condições de uso;
- [Arquitetura](docs/arquitetura.md) — organização técnica, rotas e responsabilidades do sistema;
- [Mapa da documentação](docs/README.md) — percursos completos de uso, educação, pesquisa e engenharia.

## Desenvolvimento local

O desenvolvimento requer [Node.js 22](https://nodejs.org/en/download). Depois de clonar o repositório:

```bash
npm ci
npm run dev
```

O aplicativo é servido em `http://127.0.0.1:4182`.

A configuração do ambiente, as verificações locais e o desenvolvimento para Android estão no [guia do desenvolvedor](docs/guia-desenvolvedor.md). O aplicativo Android empacota a mesma interface web e tem instruções próprias em [`android/README.md`](android/README.md). Para contribuir com o projeto, consulte também o [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licença

O código-fonte é distribuído nos termos de [`LICENSE.md`](LICENSE.md).
Componentes de terceiros preservam suas próprias licenças; os
[avisos do motor bibliográfico e dos estilos](public/vendor/bibliography/NOTICE.txt)
identificam o código sob CPAL 1.0 e os estilos sob CC BY-SA 3.0.
