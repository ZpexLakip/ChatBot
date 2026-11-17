# RevGás AI — Chatbot Inteligente de Atendimento e Vendas

### Automação comercial com Inteligência Artificial e integração a uma API real

![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6%2B-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Gemini](https://img.shields.io/badge/Google-Gemini-4285F4?style=for-the-badge&logo=google&logoColor=white)
![Status](https://img.shields.io/badge/Status-Prot%C3%B3tipo%20Funcional-blue?style=for-the-badge)

## Sobre o projeto

O **RevGás AI** é um chatbot inteligente desenvolvido para automatizar e otimizar o atendimento comercial de revendas de gás.

O projeto foi criado como uma solução acadêmica para um desafio real de negócio, utilizando Inteligência Artificial Generativa e integração com a API da plataforma RevGás.

A proposta é transformar o processo tradicional de atendimento em uma experiência mais rápida, intuitiva e automatizada, permitindo que clientes consultem produtos, verifiquem preços e iniciem pedidos por meio de uma interface conversacional.

Diferentemente de um chatbot baseado apenas em respostas predefinidas, o sistema utiliza o **Google Gemini** para interpretar mensagens em linguagem natural e conduzir o atendimento.

## Objetivos

- Automatizar etapas do atendimento comercial.
- Reduzir a necessidade de intervenção humana em consultas repetitivas.
- Facilitar o acesso a informações de produtos e preços.
- Integrar dados reais da RevGás à experiência conversacional.
- Estruturar o fluxo de pedidos e coleta de informações do cliente.
- Explorar aplicações práticas de IA generativa na automação de processos empresariais.

## Funcionalidades

### Atendimento inteligente

O chatbot interpreta perguntas em linguagem natural utilizando inteligência artificial.

### Consulta de produtos

Integração com a API RevGás para consultar produtos cadastrados, considerando informações de disponibilidade e estoque.

### Consulta de preços

Apresentação de informações comerciais obtidas por meio da API.

### Fluxo de vendas

O sistema permite iniciar uma compra e coletar informações como:

- Nome do cliente.
- Telefone de contato.
- Endereço de entrega.
- Produto desejado.
- Forma de pagamento.

### Resumo do pedido

Organização das informações coletadas para apresentar um resumo da solicitação ao cliente.

### Contexto conversacional

Manutenção do contexto da conversa para proporcionar um atendimento mais natural e consistente.

### Tratamento de solicitações

O chatbot possui mecanismos para direcionar perguntas, tratar entradas inesperadas e evitar respostas comerciais sem respaldo nos dados consultados.

## Tecnologias utilizadas

| Tecnologia | Aplicação |
|---|---|
| Node.js | Execução do backend |
| JavaScript | Lógica da aplicação |
| HTML5 | Estrutura da interface |
| CSS3 | Estilização |
| Google Gemini | Processamento de linguagem natural |
| API REST RevGás | Consulta de dados comerciais |
| JSON | Comunicação e estruturação de dados |
| dotenv | Gerenciamento de variáveis de ambiente |

## Arquitetura

A aplicação utiliza uma arquitetura modular, separando interface, processamento das mensagens, inteligência artificial e integração com serviços externos.

**Fluxo simplificado:**

1. O usuário envia uma mensagem pela interface web.
2. O backend recebe e processa a solicitação.
3. O sistema identifica a intenção do usuário.
4. Quando necessário, consulta informações na API RevGás.
5. O módulo de IA auxilia na interpretação e formulação da resposta.
6. O chatbot retorna a resposta e dá continuidade ao atendimento.

Essa separação facilita a manutenção, os testes e a evolução da aplicação.

## Estrutura do projeto

```text
revgas-ai-chatbot/
├── public/
│   └── Interface web
│
├── server/
│   ├── server.js
│   ├── chatbot.js
│   ├── revgas.js
│   ├── ia.js
│   ├── rag.js
│   ├── database.js
│   └── config.js
│
├── docs/
├── tests/
├── .env
├── package.json
└── README.md
```

**Responsabilidades dos principais módulos:**

- `server.js`: inicialização do servidor e rotas.
- `chatbot.js`: gerenciamento do fluxo conversacional.
- `revgas.js`: integração com a API RevGás.
- `ia.js`: comunicação com o modelo de inteligência artificial.
- `rag.js`: mecanismos de recuperação e utilização de informações contextuais.
- `database.js`: operações relacionadas à persistência de dados.
- `config.js`: centralização de configurações.

## Instalação e execução

### Pré-requisitos

- Node.js 22.13 ou superior.
- npm.
- Chave de API do Google Gemini.
- Credenciais válidas para acesso à API RevGás.
- Git.

### 1. Clone o repositório

```bash
git clone https://github.com/SEU-USUARIO/revgas-ai-chatbot.git
```

### 2. Acesse a pasta

```bash
cd revgas
```

### 3. Instale as dependências

```bash
npm install
```

### 4. Configure as variáveis de ambiente

Crie um arquivo `.env` na raiz do projeto.

Configure as credenciais e demais variáveis exigidas pelo código, incluindo a chave do Gemini e o acesso à API RevGás.

**Importante:** nunca publique chaves de API, tokens ou credenciais reais no GitHub.

### 5. Execute a aplicação

```bash
npm start
```

Acesse no navegador:

```text
http://localhost:3002
```

## Testes

Para executar os testes automatizados disponíveis:

```bash
npm test
```

O projeto também possui rotinas de diagnóstico voltadas à integração com a IA e com a API RevGás.

## Inteligência Artificial

O projeto utiliza o Google Gemini como componente de processamento de linguagem natural.

A IA auxilia na compreensão das mensagens, na identificação de intenções e na construção de respostas contextualizadas.

A aplicação também explora conceitos de **RAG (Retrieval-Augmented Generation)** para utilizar informações recuperadas de fontes específicas durante o atendimento.

O objetivo é combinar a flexibilidade de um modelo generativo com informações comerciais fornecidas por uma API externa.

## Integração com a API RevGás

A integração com a API RevGás permite trabalhar com informações comerciais reais, incluindo dados de produtos, preços e disponibilidade.

A solução separa a responsabilidade de consultar informações comerciais da responsabilidade de gerar respostas conversacionais.

Isso contribui para reduzir a dependência de informações estáticas e tornar o atendimento mais contextualizado.

## Estado atual e limitações

O projeto é um protótipo acadêmico funcional, com foco na demonstração de automação comercial e integração entre sistemas.

**Implementado:**
- Interface web de atendimento.
- Backend em Node.js.
- Integração com Google Gemini.
- Consultas comerciais à API RevGás.
- Coleta de informações para pedidos.
- Organização do fluxo conversacional.

**Limitações conhecidas:**
- A conclusão efetiva de vendas pela API ainda não foi validada de ponta a ponta.
- A integração direta com WhatsApp não foi validada.
- O projeto não deve ser considerado uma solução pronta para produção.

## Possíveis melhorias futuras

- Finalização automatizada de pedidos.
- Integração oficial com WhatsApp Business.
- Acompanhamento do status de entregas.
- Histórico de atendimentos.
- Painel administrativo.
- Autenticação e controle de acesso.
- Implantação em ambiente de produção.
- Monitoramento de desempenho e métricas de atendimento.

## Aprendizados

O desenvolvimento deste projeto proporcionou experiência prática em:

- Consumo e integração de APIs REST.
- Desenvolvimento backend com Node.js.
- Integração de modelos de IA generativa.
- Engenharia de prompts.
- Organização modular de software.
- Tratamento de erros em integrações externas.
- Gerenciamento de estado conversacional.
- Automação de processos comerciais.
- Desenvolvimento de soluções orientadas a problemas reais.

## Contexto acadêmico

Projeto desenvolvido com finalidade acadêmica, buscando aplicar conhecimentos de Engenharia de Software, integração de sistemas e Inteligência Artificial na resolução de um problema empresarial.

A solução representa um protótipo tecnológico e não um produto oficial da plataforma RevGás.

## Licença

Projeto desenvolvido para fins acadêmicos e demonstrativos.

O uso do código e sua redistribuição dependem da licença que vier a ser definida pelos responsáveis pelo repositório.

---

**RevGás AI — Conectando inteligência artificial, integração de sistemas e automação comercial.**
