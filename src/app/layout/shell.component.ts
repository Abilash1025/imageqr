import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { WorkbenchActionsService } from '../core/services/workbench-actions.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css'
})
export class ShellComponent {
  protected readonly actions = inject(WorkbenchActionsService);
}
