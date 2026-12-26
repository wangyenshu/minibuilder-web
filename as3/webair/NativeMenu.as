package webair
{
	import flash.events.Event;

	/** Replaces flash.display.NativeMenu. The menu bar is rendered by web.js, which reports the selected item through select(). */
	public class NativeMenu
	{
		private var items:Array = [];
		private var listener:Function;

		public function addItem(item:NativeMenuItem):void { items.push(item); }

		public function addSubmenu(menu:NativeMenu, label:String):void
		{
			var item:NativeMenuItem = new NativeMenuItem(label);
			item.submenu = menu;
			items.push(item);
		}

		/** Registers the listener for Event.SELECT. As in AIR, the event is dispatched by the selected item, which is its target. */
		public function addEventListener(type:String, listener:Function):void { this.listener = listener; }

		/** Returns the menu structure as plain objects for web.js. */
		public function describe():Array
		{
			return items.map(function(item:NativeMenuItem, ...rest):Object {
				return {label: item.label, separator: item.isSeparator, items: item.submenu ? item.submenu.describe() : null};
			});
		}

		/** Selects an item. The path consists of the item's index at each menu level, for example "0.3". */
		public function select(path:String):void
		{
			var menu:NativeMenu = this, item:NativeMenuItem;
			for each (var i:String in path.split('.'))
			{
				item = menu.items[int(i)];
				menu = item.submenu;
			}
			item.addEventListener(Event.SELECT, listener);
			item.dispatchEvent(new Event(Event.SELECT));
		}
	}
}
