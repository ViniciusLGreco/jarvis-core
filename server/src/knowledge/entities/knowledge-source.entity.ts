import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const KNOWLEDGE_SOURCE_TYPES = [
  'note',
  'web_page',
  'document',
  'meeting',
] as const;

export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];

@Entity({
  name: 'knowledge_sources',
  schema: 'app',
})
export class KnowledgeSource {
  @PrimaryGeneratedColumn('uuid', { name: 'id' })
  id!: string;

  @Column({
    name: 'title',
    type: 'varchar',
    length: 200,
  })
  title!: string;

  @Column({
    name: 'content',
    type: 'text',
  })
  content!: string;

  @Column({
    name: 'source_type',
    type: 'varchar',
    length: 40,
  })
  sourceType!: KnowledgeSourceType;

  @Column({
    name: 'source_url',
    type: 'text',
    nullable: true,
  })
  sourceUrl!: string | null;

  @Column({
    name: 'tags',
    type: 'text',
    array: true,
    default: () => "'{}'::text[]",
  })
  tags!: string[];

  @Column({
    name: 'metadata',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  metadata!: Record<string, unknown>;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
  })
  createdAt!: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
  })
  updatedAt!: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt!: Date | null;
}
