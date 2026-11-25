import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-progress-indicator',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './progress-indicator.component.html',
  styleUrl: './progress-indicator.component.css'
})
export class ProgressIndicatorComponent {
  @Input() current = 0;
  @Input() total = 0;
  @Input() message = '';
  @Input() cancellable = false;

  get percent(): number {
    if (!this.total) {
      return 0;
    }
    return Math.min(100, Math.round((this.current / this.total) * 100));
  }
}
