import { Injectable, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';

/**
 * Lets the app header (shell) trigger actions in the workbench without the two
 * components knowing about each other.
 */
@Injectable({ providedIn: 'root' })
export class WorkbenchActionsService {
  /** True when the workbench has something to clear and is not busy. */
  readonly canClear = signal(false);

  private readonly clearRequested = new Subject<void>();
  readonly clearRequested$: Observable<void> = this.clearRequested.asObservable();

  requestClear(): void {
    this.clearRequested.next();
  }
}
