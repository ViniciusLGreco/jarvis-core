/** Synthetic local inputs only; shared by focused tests and the offline comparison. */
export const LINGUISTIC_COMPARISON_FIXTURES = [
  {
    name: 'Português em parágrafos',
    content:
      'Um Design System reúne padrões e componentes acessíveis.\r\nA documentação orienta decisões de desenho.\r\n\r\n'.repeat(
        6,
      ),
  },
  {
    name: 'Títulos e listas',
    content:
      '# Biblioteca\n\n- Padrões de cores e espaçamento.\n- Componentes com documentação.\n- Exemplos de uso acessível.\n\n'.repeat(
        6,
      ),
  },
  {
    name: 'Frase longa sem pontuação',
    content:
      'componentes padrões documentação acessibilidade decisões reutilização '.repeat(
        16,
      ),
  },
  {
    name: 'Sequência sem separadores',
    content: 'x'.repeat(800),
  },
  {
    name: 'Unicode misto',
    content:
      'Ação a\u0301gil 😀 e família 👨‍👩‍👧‍👦 preservadas.\r\n\r\nCiência e coração continuam literais. 🇧🇷\n\n'.repeat(
        7,
      ),
  },
] as const;
