#!/usr/bin/python3.12
"""A bare WebKit window without any toolbar, so the page can be exactly as big as an iPhone screen."""
import os, sys, gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, WebKit2
W, H = int(os.environ.get('ARC_W', 402)), int(os.environ.get('ARC_H', 874)); base = os.path.join(os.environ['HOME'], 'site')
man = WebKit2.WebsiteDataManager(base_data_directory=base, base_cache_directory=base + '-cache'); ctx = WebKit2.WebContext.new_with_website_data_manager(man); ctx.set_automation_allowed(True)
def view(*_):
    st = WebKit2.Settings(); st.set_enable_developer_extras(True); st.set_javascript_can_access_clipboard(True); st.set_enable_write_console_messages_to_stdout(True)
    if os.environ.get('ARC_UA'): st.set_user_agent(os.environ['ARC_UA'])
    v = WebKit2.WebView(web_context=ctx, is_controlled_by_automation=True, settings=st); v.set_size_request(W, H)
    win = Gtk.Window(decorated=False, resizable=False); win.add(v); win.show_all(); v.connect('close', lambda *_: Gtk.main_quit()); return v
def begin(_c, s):
    info = WebKit2.ApplicationInfo(); info.set_name('MiniBrowser'); info.set_version(2, 52, 6); s.set_application_info(info); s.connect('create-web-view', view)
ctx.connect('automation-started', begin); Gtk.main()
