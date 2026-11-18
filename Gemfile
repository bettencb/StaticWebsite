source "https://rubygems.org"

gem "github-pages", group: :jekyll_plugins

# No longer default/bundled gems on modern Ruby, but required by Jekyll 3.9
gem "csv"
gem "webrick"
gem "bigdecimal"
gem "base64"
gem "logger"

# Liquid 4.0.x (pinned by github-pages) calls taint APIs removed in Ruby 3.2.
# github-pages runs in safe mode (no _plugins), so shim it here for local builds.
::Object.class_eval do
  def tainted?; false; end unless method_defined?(:tainted?)
  def taint; self; end unless method_defined?(:taint)
  def untaint; self; end unless method_defined?(:untaint)
end