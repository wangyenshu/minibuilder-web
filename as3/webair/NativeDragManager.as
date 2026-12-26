package webair
{
	/** Replaces flash.desktop.NativeDragManager. The page accepts every drop, so there is nothing to negotiate. */
	public class NativeDragManager
	{
		public static var dropAction:String;
		public static function acceptDragDrop(target:Object):void { }
	}
}
