import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet />',
  styles: [
    `:host { display: block; min-height: 100vh; }
     @media (min-width: 1101px) {
       :host { height: 100vh; height: 100dvh; min-height: 0; overflow: hidden; }
     }`
  ]
})
export class AppComponent {
  title = 'ImageQR';
}
