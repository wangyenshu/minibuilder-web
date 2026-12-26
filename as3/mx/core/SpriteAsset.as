package mx.core
{
	import flash.display.BitmapData;
	import flash.geom.Matrix;
	import flash.geom.Rectangle;
	import flash.utils.Dictionary;

	/**
	 * Replaces the Flex class of the same name, which is the base class of the images in the OrangeLAF skin.
	 *
	 * Ruffle 0.8.0 stores scale9Grid but ignores it when rendering, so that borders and corners are stretched.
	 * This class renders the image into a BitmapData once per class and draws the nine regions itself.
	 */
	public class SpriteAsset extends FlexSprite
	{
		private static var images:Dictionary = new Dictionary;   // class -> BitmapData

		private var image:BitmapData;
		private var grid:Rectangle;
		private var w:Number;
		private var h:Number;

		public function SpriteAsset()
		{
			grid = scale9Grid;
			if (!grid || !numChildren) return;
			w = super.width;
			h = super.height;
			var type:Object = Object(this).constructor;
			image = images[type];
			if (!image)
			{
				image = images[type] = new BitmapData(w, h, true, 0);
				image.draw(this);
			}
			scale9Grid = null;
			while (numChildren) removeChildAt(0);
			draw();
		}

		override public function get width():Number { return image ? w : super.width; }
		override public function get height():Number { return image ? h : super.height; }

		override public function set width(value:Number):void
		{
			if (!image) super.width = value;
			else if (value != w) { w = value; draw(); }
		}

		override public function set height(value:Number):void
		{
			if (!image) super.height = value;
			else if (value != h) { h = value; draw(); }
		}

		private function draw():void
		{
			var fromX:Array = [0, grid.left, grid.right, image.width], fromY:Array = [0, grid.top, grid.bottom, image.height];
			var toX:Array = stretch(fromX, w), toY:Array = stretch(fromY, h);
			graphics.clear();
			for (var i:int = 0; i < 3; i++)
				for (var j:int = 0; j < 3; j++)
				{
					var width:Number = toX[i + 1] - toX[i], height:Number = toY[j + 1] - toY[j];
					if (width <= 0 || height <= 0) continue;
					var sx:Number = width / (fromX[i + 1] - fromX[i]), sy:Number = height / (fromY[j + 1] - fromY[j]);
					graphics.beginBitmapFill(image, new Matrix(sx, 0, 0, sy, toX[i] - fromX[i] * sx, toY[j] - fromY[j] * sy), false);
					graphics.drawRect(toX[i], toY[j], width, height);
					graphics.endFill();
				}
		}

		/** Maps the grid lines to the given size. The outer regions keep their size unless both do not fit. */
		private static function stretch(from:Array, size:Number):Array
		{
			var first:Number = from[1], last:Number = from[3] - from[2], scale:Number = Math.min(1, size / (first + last));
			return [0, first * scale, size - last * scale, size];
		}
	}
}
