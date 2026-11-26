// ======================================================================
/*!
 * \brief Tests for the expressions of map styles
 */
// ======================================================================

#include "Expression.h"

#define BOOST_TEST_MODULE ExpressionTest
#include <boost/test/included/unit_test.hpp>
#include <string>

using namespace SmartMet::Engine::OSM;

// The letters at the ends of Latin Extended-A have their case pairs elsewhere: Ÿ (U+0178) is
// the upper case of ÿ (U+00FF) and ſ (U+017F) is a lower case s. They were changed to the
// neighbouring letters Ź and ž.

BOOST_AUTO_TEST_CASE(case_of_letters_without_neighbouring_pairs)
{
  BOOST_CHECK_EQUAL(changeCase("Ÿ", false), "ÿ");
  BOOST_CHECK_EQUAL(changeCase("ÿ", true), "Ÿ");
  BOOST_CHECK_EQUAL(changeCase("ſ", true), "S");
  BOOST_CHECK_EQUAL(changeCase("ſ", false), "ſ");
}

BOOST_AUTO_TEST_CASE(case_of_latin_extended_a_pairs)
{
  BOOST_CHECK_EQUAL(changeCase("Źž", false), "źž");
  BOOST_CHECK_EQUAL(changeCase("źŽ", true), "ŹŽ");
  BOOST_CHECK_EQUAL(changeCase("Āĸ", false), "āĸ");
}
