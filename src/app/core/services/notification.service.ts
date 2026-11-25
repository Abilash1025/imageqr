import { Injectable, signal } from '@angular/core';

export type NotificationKind = 'info' | 'success' | 'warning' | 'danger';

export interface AppNotification {
  id: number;
  kind: NotificationKind;
  message: string;
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private nextId = 1;
  readonly notifications = signal<AppNotification[]>([]);

  show(message: string, kind: NotificationKind = 'info', ttlMs = 5000): void {
    const item: AppNotification = { id: this.nextId++, kind, message };
    this.notifications.update((list) => [...list, item]);
    if (ttlMs > 0) {
      setTimeout(() => this.dismiss(item.id), ttlMs);
    }
  }

  success(message: string): void {
    this.show(message, 'success');
  }

  warning(message: string): void {
    this.show(message, 'warning', 7000);
  }

  error(message: string): void {
    this.show(message, 'danger', 9000);
  }

  dismiss(id: number): void {
    this.notifications.update((list) => list.filter((n) => n.id !== id));
  }

  clear(): void {
    this.notifications.set([]);
  }
}
