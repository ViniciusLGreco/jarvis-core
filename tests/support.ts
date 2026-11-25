export const record = {
  id: '0e791ac1-adc5-4bf4-853e-15d235d21d46',
  title: 'Conhecimento sintético',
  content: '<script>conteúdo deve permanecer texto</script>',
  sourceType: 'note' as const,
  sourceUrl: null,
  tags: ['teste'],
  metadata: { project: 'synthetic' },
  createdAt: '2026-11-25T12:00:00.000Z',
  updatedAt: '2026-11-25T12:00:00.000Z',
  deletedAt: null,
}
export const list = {
  items: [record],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
}
export const input = {
  title: record.title,
  content: record.content,
  sourceType: record.sourceType,
  tags: record.tags,
  metadata: record.metadata,
}
