package webair
{
	import flash.events.EventDispatcher;

	/** Replaces flash.display.NativeMenuItem. */
	public class NativeMenuItem extends EventDispatcher
	{
		public var label:String;
		public var isSeparator:Boolean;
		public var data:Object;
		public var submenu:NativeMenu;

		public function NativeMenuItem(label:String = '', isSeparator:Boolean = false)
		{
			this.label = label;
			this.isSeparator = isSeparator;
		}
	}
}
