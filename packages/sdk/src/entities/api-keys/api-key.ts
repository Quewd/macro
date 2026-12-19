import type { UserApiKeyInfo } from '../../../generated/storage/types.gen';
import { QuewdNotFoundError, unwrap } from '../../utils';
import type { QuewdClient } from '../../utils/client';
import { QuewdEntity } from '../entity';

/** A user API key's metadata. Secrets are returned only at creation. */
export class UserApiKey extends QuewdEntity<UserApiKeyInfo> {
  /** Construct a lazy key handle. */
  static byId(client: QuewdClient, id: string): UserApiKey {
    return new UserApiKey(client, id);
  }

  /** Seed from metadata, deliberately excluding the secret. */
  static from(client: QuewdClient, record: UserApiKeyInfo): UserApiKey {
    return new UserApiKey(client, record.id, {
      id: record.id,
      name: record.name,
      createdAt: record.createdAt,
    });
  }

  protected async fetch(): Promise<UserApiKeyInfo> {
    const record = unwrap(
      await this.client.storage.listUserApiKeys(),
    ).keys.find((k) => k.id === this.id);
    if (!record)
      throw new QuewdNotFoundError(`API key ${this.id} is unavailable`);
    return record;
  }

  /** Human readable label. */
  readonly name = this.field('name');

  /** Creation time. */
  readonly createdAt = this.field('createdAt');

  /**
   * Revoke this key.
   *
   * @destructive
   * @idempotent
   */
  async delete(): Promise<void> {
    await this.mutate((c) =>
      c.storage.deleteUserApiKey({ path: { id: this.id } }),
    );
  }
}
