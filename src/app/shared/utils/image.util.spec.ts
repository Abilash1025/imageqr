import { computeTileRects } from './image.util';

describe('computeTileRects', () => {
  it('creates correct row/column positions', () => {
    const tiles = computeTileRects(100, 80, 2, 2);
    expect(tiles.length).toBe(4);
    expect(tiles[0]).toEqual(jasmine.objectContaining({ row: 0, column: 0, tileId: 0, x: 0, y: 0 }));
    expect(tiles[1]).toEqual(jasmine.objectContaining({ row: 0, column: 1, tileId: 1 }));
    expect(tiles[2]).toEqual(jasmine.objectContaining({ row: 1, column: 0, tileId: 2 }));
    expect(tiles[3]).toEqual(jasmine.objectContaining({ row: 1, column: 1, tileId: 3 }));
  });

  it('handles uneven dimensions without gaps or overlaps', () => {
    const tiles = computeTileRects(10, 10, 3, 3);
    expect(tiles.length).toBe(9);
    const covered = tiles.reduce((sum, t) => sum + t.width * t.height, 0);
    // Coverage equals image area for non-overlapping partition
    expect(covered).toBe(100);
    expect(tiles[0].width + tiles[1].width + tiles[2].width).toBe(10);
  });
});
