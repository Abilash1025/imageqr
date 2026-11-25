import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { toSignal } from '@angular/core/rxjs-interop';
import { NotificationService } from '../core/services/notification.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css'
})
export class ShellComponent {
  private readonly router = inject(Router);
  readonly notifications = inject(NotificationService);

  readonly mobileOpen = signal(false);

  private readonly navEnd = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)),
    { initialValue: null }
  );

  readonly currentUrl = computed(() => this.navEnd()?.urlAfterRedirects ?? this.router.url);

  readonly pageTitle = computed(() => {
    const url = this.currentUrl();
    const match = this.navItems.find((item) => url.startsWith(item.path));
    return match?.label ?? 'ImageQR';
  });

  readonly navItems = [
    { path: '/dashboard', label: 'Dashboard', icon: '⌂' },
    { path: '/encode', label: 'Encode Image', icon: '▣' },
    { path: '/decode', label: 'Decode Image', icon: '◇' },
    { path: '/about', label: 'About ImageQR', icon: 'ℹ' }
  ];

  toggleMobile(): void {
    this.mobileOpen.update((v) => !v);
  }

  closeMobile(): void {
    this.mobileOpen.set(false);
  }
}
