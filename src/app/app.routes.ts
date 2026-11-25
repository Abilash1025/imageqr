import { Routes } from '@angular/router';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent)
      },
      {
        path: 'encode',
        loadComponent: () =>
          import('./features/encoder/encoder.component').then((m) => m.EncoderComponent)
      },
      {
        path: 'decode',
        loadComponent: () =>
          import('./features/decoder/decoder.component').then((m) => m.DecoderComponent)
      },
      {
        path: 'about',
        loadComponent: () =>
          import('./features/about/about.component').then((m) => m.AboutComponent)
      }
    ]
  },
  { path: '**', redirectTo: 'dashboard' }
];
