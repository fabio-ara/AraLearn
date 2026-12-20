# Autoria contextual: responsabilidades, escopos e estados

A autoria contextual reúne cada decisão ao conteúdo a que ela se aplica. O curso é a raiz; módulos, lições, microssequências, explicações e unidades são localizados por referências humanas ou por referências opacas devolvidas pelo serviço. O assistente externo consulta e altera esses mesmos registros pelos canais MCP e Actions, enquanto o proprietário pode editar diretamente textos no Estudo.

A pessoa define a intenção, discute propostas com o assistente e confere o resultado salvo. A revisão humana permanece uma declaração explícita sobre cada objeto inspecionado. O [guia da pessoa autora](guia-professor-autor.md) apresenta o percurso de uso.

## Referências e limites da operação

As tarefas públicas localizam cursos por título e objetos por título, posição ou referência de uma leitura anterior. Uma referência é **opaca** quando o cliente deve devolvê-la intacta; o servidor resolve as identidades internas e confere novamente os direitos. Uma indicação ambígua exige esclarecimento antes de escolher o objeto.

Cada escrita informa a revisão do curso lida e recebe uma identidade de pedido, `requestId`, para recuperação. Se outra sessão alterar o alvo, o servidor recusa a gravação e a pessoa relê o estado atual. A recuperação de um pedido cuja resposta se perdeu consulta o recibo original antes de qualquer repetição.

O servidor separa edição, correção, inspeção e declaração de revisão. Editar um texto não declara revisão nem aprova uma observação. Registrar um parecer de IA não substitui a decisão humana.

<a id="mapa-curricular-salvo-por-recortes"></a>

## Mapa curricular salvo por recortes

O mapa pode ser salvo por módulos, lições e microssequências. `salvar_mapa_curricular` grava o rascunho completo, e `salvar_ramo_curricular` inclui ou altera um ramo sem substituir os demais. `mover_ramo_curricular`, `duplicar_ramo_curricular` e `remover_ramo_curricular` atuam sobre o ramo e seus descendentes, preservando as relações que ainda forem válidas.

As **partes de autoria** agrupam microssequências para produção e são independentes da hierarquia curricular. O mapa pode mudar por recortes enquanto as unidades já salvas conservam sua identidade. Uma remoção protegida impede que uma dependência sobrevivente fique apontando para um ramo ausente. A aprovação do mapa usa a referência da versão completa que foi lida, conforme [Planejamento contextual](planejamento-contextual.md).

O [modelo didático](modelo-didatico.md) explica os níveis do percurso. A [estrutura por referência](estrutura-curricular-por-referencia.md) detalha a movimentação e a cópia de ramos.

<a id="parâmetros-origem-e-persistência"></a>

## Parâmetros: origem e persistência

A configuração pedagógica pertence ao curso e admite valores em escopos curriculares. O catálogo único define os valores aceitos, os alvos de cada parâmetro e a herança entre curso, lição, microssequência e unidade. `consultar_configuracao` lê o estado solicitado e o aplicado; `ajustar_configuracao` registra um lote atômico de escolhas explícitas, valores automáticos ou restauração de herança. Condições de pesquisa prevalecem sobre escolhas automáticas quando se aplicam ao mesmo contexto.

Não há perfis de autoria nem parâmetros manuais pessoais salvos na conta. O processo de cada tarefa é resolvido no pedido corrente: o campo `processo` devolve a referência `mandato-v2:` calculada a partir da conta, do curso e das condições atuais, ou `autonomo: true` expressa a autorização para produzir com o mapa em rascunho naquele curso. O [processo por tarefa](parametros-de-autoria.md) descreve a resolução e a recuperação.

A configuração aplicada à unidade é diferente da intenção para trabalhos futuros. Uma mudança de intenção não reescreve o conteúdo salvo; `aplicar_configuracao_instrucional` registra expressamente a aplicação no recorte inspecionado.

## Intenção, aplicado, edição e revisão

A leitura de uma decisão mostra significado, valor efetivo, procedência e escopo. Havendo conteúdo produzido, a leitura mostra também a configuração aplicada ou informa que o registro está ausente. A distinção entre intenção e aplicação evita tratar uma mudança futura como alteração retroativa das unidades já salvas.

| Estado ou ação | O que afirma | O que permanece separado |
| --- | --- | --- |
| Rascunho local | Existem alterações pendentes neste dispositivo. | Conteúdo salvo, revisão e acesso de terceiros. |
| Salvar edição no Estudo | A mudança autorizada foi persistida, com a intervenção registrada. | Declaração de revisão. |
| Registrar observação | Existe um comentário ligado ao objeto ou a vários alvos. | Correção do texto e aplicação de configuração. |
| Declarar revisão | A pessoa declara inspeção do conteúdo salvo identificado. | Prova de leitura, correção, eficácia e autorização de acesso. |
| Retirar declaração | A declaração foi retirada reversivelmente. | Conteúdo salvo e direitos de leitura ou de arquivo. |
| Revisão desatualizada | O conteúdo ou os dados pertinentes mudaram após a inspeção. | Apagamento da evidência histórica ou aprovação automática do conteúdo novo. |
| Compartilhar acesso | O proprietário concede leitura ao conteúdo salvo. | Edição, cópia e direitos de arquivo. |

Uma alteração material na base, nas fontes ou nos requisitos pode exigir reinspeção das unidades relacionadas. A análise de impacto percorre os vínculos conhecidos e informa até onde eles permitem acompanhar a mudança. Um parecer de IA fica vinculado à base lida; a declaração humana conserva registro próprio.

## Localização e continuidade da interface

**Estudo** é a área principal. Nela ficam a prévia do curso, a fila **Rever**, a leitura das unidades, a explicação e a edição direta de textos pelo proprietário. O seletor **Perfil** abre um espaço reservado e sem coleta de dados. **Configurações** permanece no cabeçalho de Estudo e reúne conta, aparência, sincronização, conexão do assistente e, para administradores, manutenção.

As ações sobre o curso ficam em **Ações deste curso**: compartilhar, fontes e arquivos, áudio do curso, copiar quando permitido, zerar progresso e excluir, sair ou remover a cópia local. Links `#/estudo/...` identificam o curso, o objeto opcional e a revisão; um endereço inválido ou não autorizado não seleciona outro curso.

Na unidade, **Visualizar**, **Editar** e **Assistência por IA** usam a mesma apresentação. A edição destaca apenas campos permitidos, preserva a estrutura e valida o componente antes de salvar. Na explicação, **Editar explicação** altera o título e os campos textuais disponíveis. O [sistema visual](sistema-visual.md) descreve foco, dimensões e acessibilidade.

No Android, o botão Voltar fecha primeiro diálogos e painéis, depois sai do Perfil reservado, depois retorna no Estudo e encerra o aplicativo após confirmar o envio local. O [guia do Android](../android/README.md) detalha essa composição.

## Verificação e rastreabilidade

| Propriedade | Onde verificar |
| --- | --- |
| Mapa salvo por recortes e proteção de dependências | [Planejamento contextual](planejamento-contextual.md), testes das tarefas estruturais e do servidor de Actions. |
| Processo por tarefa e configuração aplicada | [Processo por tarefa](parametros-de-autoria.md), testes de desenho, de parâmetros e do servidor de Actions. |
| Edição direta e ausência de foco vazio nos cartões | [Uso do aplicativo](uso-do-app.md#editar-uma-unidade-no-próprio-conteúdo) e testes de estudo. |
| Rotas, Perfil reservado e retorno no Android | [Uso do aplicativo](uso-do-app.md), testes de rotas e de navegação de retorno. |
| Equivalência entre MCP e Actions | [MCP](autoria-mcp.md), [Actions](autoria-actions.md) e testes do catálogo compartilhado. |
| Recuperação de resposta incerta | [Fluxos e contratos](fluxos-prompts-e-contratos.md) e [observações](observacoes-pedagogicas.md). |

Testes de domínio verificam regras; testes com banco verificam persistência e concorrência; testes de interface exercitam interação e continuidade. Uma conversa conectada e a inspeção visual da versão publicada completam recortes diferentes. Cada resultado precisa identificar a versão, o ambiente e as ações executadas.
