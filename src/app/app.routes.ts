import { Routes } from '@angular/router';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'app' },
      {
        path: 'app',
        loadComponent: () =>
          import('./features/workbench/workbench.component').then((m) => m.WorkbenchComponent)
      },
      // Keep legacy routes pointed at the one-page workbench
      { path: 'dashboard', redirectTo: 'app' },
      { path: 'encode', redirectTo: 'app' },
      { path: 'decode', redirectTo: 'app' },
      {
        path: 'about',
        loadComponent: () =>
          import('./features/about/about.component').then((m) => m.AboutComponent)
      }
    ]
  },
  { path: '**', redirectTo: 'app' }
];
